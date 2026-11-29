import Link from "next/link";
import { Award, Download, PackageMinus, Receipt, ShoppingBag, TrendingUp } from "lucide-react";
import { z } from "zod";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  buildCounterAccessoriesReport,
  buildTopSellingProductsReport,
  resolveAuthorizedReportScope,
  type ReportCounterSale,
  type ReportCounterSaleItem,
  type ReportOnlineOrder,
  type ReportOnlineOrderItem,
  type ReportProductCatalogItem,
  type ReportReturnMovement,
} from "@/features/reports/calculate";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";

const filtersSchema = z.object({
  scope: z.string().trim().optional().default("current"),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

type AmountRow = { total: number | string };

export const metadata = { title: "Relatórios" };

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const raw = await searchParams;
  const now = new Date();
  const startDefault = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const parsed = filtersSchema.parse(raw);
  const from = parsed.from ?? startDefault;
  const to = parsed.to ?? now.toISOString().slice(0, 10);
  const fromIso = `${from}T00:00:00Z`;
  const toIso = `${to}T23:59:59.999Z`;

  const [supabase, { current, units }] = await Promise.all([createClient(), getBusinessUnitContext()]);
  const reportScope = resolveAuthorizedReportScope({
    scope: parsed.scope,
    current,
    units,
  });
  const scopedIds = reportScope.scopedUnitIds.length
    ? reportScope.scopedUnitIds
    : ["00000000-0000-0000-0000-000000000000"];

  const [salesResult, ordersResult, osResult, inventoryResult, productsResult, returnsResult] = await Promise.all([
    supabase
      .from("sales")
      .select(
        "id,business_unit_id,customer_id,status,subtotal,discount,total,created_at,sale_items(id,sale_id,product_id,product_name,sku,quantity,unit_price,discount,total)",
      )
      .in("business_unit_id", scopedIds)
      .gte("created_at", fromIso)
      .lte("created_at", toIso),
    supabase
      .from("online_orders")
      .select(
        "id,business_unit_id,customer_id,status,subtotal,discount,delivery_fee,total,created_at,delivered_at,online_order_items(id,order_id,product_id,product_name,sku,quantity,unit_price,total)",
      )
      .in("business_unit_id", scopedIds)
      .gte("created_at", fromIso)
      .lte("created_at", toIso),
    supabase
      .from("service_orders")
      .select("total,business_unit_id,service_order_statuses!inner(code)")
      .in("service_order_statuses.code", ["FATURADO", "FECHADO"])
      .gte("updated_at", fromIso)
      .lte("updated_at", toIso)
      .in("business_unit_id", scopedIds),
    supabase.from("inventory").select("quantity,products!inner(minimum_stock)").in("business_unit_id", scopedIds),
    supabase.from("products").select("id,name,sku,is_accessory").is("deleted_at", null),
    supabase
      .from("inventory_movements")
      .select("business_unit_id,product_id,type,quantity,reference_type,reference_id")
      .in("business_unit_id", scopedIds)
      .in("type", ["RETURN"])
      .in("reference_type", ["SALE", "ONLINE_ORDER"])
      .gte("created_at", fromIso)
      .lte("created_at", toIso),
  ]);

  const rawSales = (salesResult.data ?? []) as unknown as (ReportCounterSale & {
    sale_items?: ReportCounterSaleItem[] | null;
  })[];
  const rawOrders = (ordersResult.data ?? []) as unknown as (ReportOnlineOrder & {
    online_order_items?: ReportOnlineOrderItem[] | null;
  })[];

  const completedSales = rawSales.filter((row) => row.status === "COMPLETED");
  const deliveredOrders = rawOrders.filter(
    (row) => row.status === "DELIVERED" && (!row.delivered_at || (row.delivered_at >= fromIso && row.delivered_at <= toIso)),
  );
  const billedOperations = [
    ...completedSales,
    ...deliveredOrders,
    ...((osResult.data ?? []) as AmountRow[]),
  ] as AmountRow[];

  const revenue = billedOperations.reduce((sum, row) => sum + Number(row.total), 0);
  const ticket = billedOperations.length ? revenue / billedOperations.length : 0;
  const lowStock = (inventoryResult.data ?? []).filter(
    (row) => Number(row.quantity) <= Number((row.products as unknown as { minimum_stock: number }).minimum_stock),
  ).length;

  const saleItems: ReportCounterSaleItem[] = rawSales.flatMap((sale) =>
    (sale.sale_items ?? []).map((item) => ({ ...item, sale_id: item.sale_id || sale.id })),
  );
  const onlineOrderItems: ReportOnlineOrderItem[] = rawOrders.flatMap((order) =>
    (order.online_order_items ?? []).map((item) => ({ ...item, order_id: item.order_id || order.id })),
  );
  const catalogProducts: ReportProductCatalogItem[] = ((productsResult.data ?? []) as unknown as {
    id: string;
    name: string;
    sku: string | null;
    is_accessory?: boolean | null;
  }[]).map((product) => ({
    id: product.id,
    name: product.name,
    sku: product.sku,
    is_accessory: Boolean(product.is_accessory),
  }));
  const returnMovements = (returnsResult.data ?? []) as unknown as ReportReturnMovement[];

  const authorizedUnitIds = reportScope.authorizedUnits.map((unit) => unit.id);
  const counterAccessoriesReport = buildCounterAccessoriesReport({
    sales: rawSales,
    saleItems,
    products: catalogProducts,
    returnMovements,
    authorizedUnitIds,
    scopedUnitIds: reportScope.scopedUnitIds,
    from,
    to,
  });

  const topSellingProductsReport = buildTopSellingProductsReport({
    sales: rawSales,
    saleItems,
    onlineOrders: rawOrders,
    onlineOrderItems,
    products: catalogProducts,
    units: reportScope.authorizedUnits,
    scopedUnitIds: reportScope.scopedUnitIds,
    returnMovements,
    from,
    to,
  });

  const scopeLabel =
    reportScope.mode === "all"
      ? "Consolidado (todas as unidades autorizadas)"
      : (reportScope.selectedUnit?.name ?? current?.name ?? "Unidade atual");

  const csvScopeParam =
    reportScope.scopeValue === "all" || reportScope.scopeValue === "current"
      ? reportScope.scopeValue
      : (reportScope.selectedUnit?.id ?? "current");
  const params = new URLSearchParams({ scope: csvScopeParam, from, to });

  return (
    <>
      <PageHeader
        title="Relatórios"
        description="Indicadores operacionais por unidade ou visão consolidada, com exportação auditada."
        action={
          <Link
            href={`/api/relatorios/vendas.csv?${params}`}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-white"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </Link>
        }
      />

      <Card className="p-5">
        <form className="grid gap-4 sm:grid-cols-4 sm:items-end">
          <label className="text-sm font-medium">
            Unidade / Visão
            <select
              name="scope"
              defaultValue={reportScope.scopeValue}
              className="mt-2 h-10 w-full rounded-lg border bg-white px-3"
            >
              <option value="current">Unidade atual ({current?.name ?? "selecionada"})</option>
              <option value="all">Consolidado (todas as unidades)</option>
              {reportScope.authorizedUnits.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-medium">
            De
            <input name="from" type="date" defaultValue={from} className="mt-2 h-10 w-full rounded-lg border bg-white px-3" />
          </label>
          <label className="text-sm font-medium">
            Até
            <input name="to" type="date" defaultValue={to} className="mt-2 h-10 w-full rounded-lg border bg-white px-3" />
          </label>
          <button className="h-10 rounded-lg border bg-white px-4 text-sm font-semibold">Aplicar filtros</button>
        </form>
      </Card>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Metric icon={<TrendingUp />} label="Faturamento" value={formatCurrency(revenue)} />
        <Metric icon={<Receipt />} label="Operações faturadas" value={String(billedOperations.length)} />
        <Metric icon={<Receipt />} label="Ticket médio" value={formatCurrency(ticket)} />
        <Metric icon={<PackageMinus />} label="Produtos no mínimo ou abaixo" value={String(lowStock)} />
      </section>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
              <ShoppingBag className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-semibold">Acessórios vendidos no balcão</h2>
              <p className="text-xs text-muted">
                Vendas presenciais concluídas no PDV ({scopeLabel}) de {from} a {to}. Exclui delivery e materiais
                consumidos em O.S.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <div>
              <span className="text-muted">Quantidade líquida: </span>
              <strong>{counterAccessoriesReport.totalQuantity} un.</strong>
            </div>
            <div>
              <span className="text-muted">Total líquido vendido: </span>
              <strong>{formatCurrency(counterAccessoriesReport.totalAmount)}</strong>
            </div>
          </div>
        </div>
        {counterAccessoriesReport.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3">Produto</th>
                  <th className="px-5 py-3">SKU</th>
                  <th className="px-5 py-3 text-right">Quantidade líquida</th>
                  <th className="px-5 py-3 text-right">Valor vendido (após descontos)</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {counterAccessoriesReport.rows.map((row) => (
                  <tr key={row.productId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5 font-medium">{row.productName}</td>
                    <td className="px-5 py-3.5 text-muted">{row.sku}</td>
                    <td className="px-5 py-3.5 text-right font-semibold">{row.netQuantity} un.</td>
                    <td className="px-5 py-3.5 text-right font-semibold">{formatCurrency(row.netAmount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t bg-slate-50 font-semibold">
                <tr>
                  <td className="px-5 py-3" colSpan={2}>
                    Total de acessórios vendidos no balcão
                  </td>
                  <td className="px-5 py-3 text-right">{counterAccessoriesReport.totalQuantity} un.</td>
                  <td className="px-5 py-3 text-right">{formatCurrency(counterAccessoriesReport.totalAmount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Nenhum acessório vendido no balcão"
            description="Não há vendas presenciais concluídas com itens classificados como acessórios neste período e unidade."
          />
        )}
      </Card>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-blue-50 p-2.5 text-blue-700">
              <Award className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-semibold">Produtos mais vendidos</h2>
              <p className="text-xs text-muted">
                Ranking por quantidade líquida comercializada ({scopeLabel}) de {from} a {to}, com abertura por loja e
                total consolidado. Exclui serviços, orçamentos em aberto e movimentações avulsas de estoque.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <div>
              <span className="text-muted">Assistência Técnica: </span>
              <strong>{topSellingProductsReport.technicalAssistanceQuantity} un.</strong>
            </div>
            <div>
              <span className="text-muted">Loja e Delivery: </span>
              <strong>{topSellingProductsReport.storeDeliveryQuantity} un.</strong>
            </div>
            <div>
              <span className="text-muted">Total consolidado: </span>
              <strong>{topSellingProductsReport.totalQuantity} un.</strong>
            </div>
          </div>
        </div>
        {topSellingProductsReport.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3">Posição</th>
                  <th className="px-5 py-3">Produto</th>
                  <th className="px-5 py-3">SKU</th>
                  <th className="px-5 py-3 text-right">Assistência Técnica</th>
                  <th className="px-5 py-3 text-right">Loja e Delivery</th>
                  <th className="px-5 py-3 text-right">Total consolidado</th>
                  <th className="px-5 py-3 text-right">Valor líquido</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {topSellingProductsReport.rows.map((row) => (
                  <tr key={row.productId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <Badge tone={row.rank <= 3 ? "success" : "neutral"}>#{row.rank}</Badge>
                    </td>
                    <td className="px-5 py-3.5 font-medium">{row.productName}</td>
                    <td className="px-5 py-3.5 text-muted">{row.sku}</td>
                    <td className="px-5 py-3.5 text-right">{row.technicalAssistanceQuantity} un.</td>
                    <td className="px-5 py-3.5 text-right">{row.storeDeliveryQuantity} un.</td>
                    <td className="px-5 py-3.5 text-right font-semibold">{row.totalQuantity} un.</td>
                    <td className="px-5 py-3.5 text-right font-semibold">{formatCurrency(row.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t bg-slate-50 font-semibold">
                <tr>
                  <td className="px-5 py-3" colSpan={3}>
                    Total de produtos comercializados
                  </td>
                  <td className="px-5 py-3 text-right">{topSellingProductsReport.technicalAssistanceQuantity} un.</td>
                  <td className="px-5 py-3 text-right">{topSellingProductsReport.storeDeliveryQuantity} un.</td>
                  <td className="px-5 py-3 text-right">{topSellingProductsReport.totalQuantity} un.</td>
                  <td className="px-5 py-3 text-right">{formatCurrency(topSellingProductsReport.totalAmount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Nenhum produto comercializado no período"
            description="Não foram encontradas vendas concluídas para os filtros de unidade e período selecionados."
          />
        )}
      </Card>
    </>
  );
}

function Metric({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <Card className="p-5">
      <span className="text-primary">{icon}</span>
      <p className="mt-3 text-sm text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </Card>
  );
}

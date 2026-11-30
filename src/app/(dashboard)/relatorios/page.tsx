import Link from "next/link";
import { Award, Download, PackageMinus, Receipt, ShoppingBag, TrendingUp, AlertTriangle } from "lucide-react";
import { z } from "zod";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  buildCounterAccessoriesReport,
  buildReplenishmentRankingReport,
  calculateUnitSales,
  resolveAuthorizedReportScope,
  type ReportCounterSale,
  type ReportCounterSaleItem,
  type ReportOnlineOrder,
  type ReportOnlineOrderItem,
  type ReportProductCatalogItem,
  type ReportReturnMovement,
  type ReportServiceOrder,
} from "@/features/reports/calculate";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";

const filtersSchema = z.object({
  scope: z.string().trim().optional().default("current"),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});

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

  const [supabase, { current, units }] = await Promise.all([createClient(), getBusinessUnitContext()]);
  const reportScope = resolveAuthorizedReportScope({
    scope: parsed.scope,
    current,
    units,
  });

  const selectedUnit = reportScope.selectedUnit ?? current;
  if (!selectedUnit) {
    return (
      <>
        <PageHeader title="Relatórios" description="Indicadores operacionais e de reposição do ambiente ativo." />
        <Card className="p-10">
          <EmptyState title="Nenhuma unidade selecionada" description="Selecione um ambiente operacional para visualizar os relatórios." />
        </Card>
      </>
    );
  }

  const unitId = selectedUnit.id;

  let readFailure = false;
  let rawSales: ReportCounterSale[] = [];
  let rawOrders: ReportOnlineOrder[] = [];
  let rawServiceOrders: ReportServiceOrder[] = [];
  const saleItems: ReportCounterSaleItem[] = [];
  const onlineOrderItems: ReportOnlineOrderItem[] = [];
  let catalogProducts: ReportProductCatalogItem[] = [];
  let returnMovements: ReportReturnMovement[] = [];
  let lowStockCount = 0;

  const emptyAsyncResult = Promise.resolve({ data: [] as never[], error: null });

  try {
    const [salesResult, ordersResult, osResult, inventoryResult, productsResult, returnsResult] = await Promise.all([
      selectedUnit.type === "STORE_DELIVERY" || selectedUnit.type === "TECHNICAL_ASSISTANCE"
        ? supabase
            .from("sales")
            .select(
              "id,business_unit_id,customer_id,status,subtotal,discount,total,created_at,sale_items(id,sale_id,product_id,product_name,sku,quantity,unit_price,discount,total)",
            )
            .eq("business_unit_id", unitId)
            .gte("created_at", `${from}T00:00:00-03:00`)
            .lte("created_at", `${to}T23:59:59.999-03:00`)
        : emptyAsyncResult,

      selectedUnit.type === "STORE_DELIVERY"
        ? supabase
            .from("online_orders")
            .select(
              "id,business_unit_id,customer_id,status,subtotal,discount,delivery_fee,total,created_at,delivered_at,online_order_items(id,order_id,product_id,product_name,sku,quantity,unit_price,total)",
            )
            .eq("business_unit_id", unitId)
            .eq("status", "DELIVERED")
            .gte("delivered_at", `${from}T00:00:00-03:00`)
            .lte("delivered_at", `${to}T23:59:59.999-03:00`)
        : emptyAsyncResult,

      selectedUnit.type === "TECHNICAL_ASSISTANCE"
        ? supabase
            .from("service_orders")
            .select("id,total,business_unit_id,customer_id,created_at,updated_at,billed_at,service_order_statuses!inner(code)")
            .in("service_order_statuses.code", ["FATURADO", "FECHADO"])
            .eq("business_unit_id", unitId)
        : emptyAsyncResult,

      supabase
        .from("inventory")
        .select("product_id,quantity,products!inner(id,minimum_stock)")
        .eq("business_unit_id", unitId),

      supabase
        .from("products")
        .select("id,name,sku,is_accessory,minimum_stock,inventory(quantity)")
        .eq("business_unit_id", unitId)
        .is("deleted_at", null),

      supabase
        .from("inventory_movements")
        .select("business_unit_id,product_id,type,quantity,reference_type,reference_id,created_at")
        .eq("business_unit_id", unitId)
        .in("type", ["RETURN"])
        .in("reference_type", ["SALE", "ONLINE_ORDER"]),
    ]);

    if (salesResult.error || ordersResult.error || osResult.error || productsResult.error) {
      readFailure = true;
    } else {
      rawSales = ((salesResult.data ?? []) as unknown as (ReportCounterSale & {
        sale_items?: ReportCounterSaleItem[] | null;
      })[]).map((sale) => {
        const items = sale.sale_items ?? [];
        items.forEach((it) => saleItems.push({ ...it, sale_id: it.sale_id || sale.id }));
        return sale;
      });

      rawOrders = ((ordersResult.data ?? []) as unknown as (ReportOnlineOrder & {
        online_order_items?: ReportOnlineOrderItem[] | null;
      })[]).map((order) => {
        const items = order.online_order_items ?? [];
        items.forEach((it) => onlineOrderItems.push({ ...it, order_id: it.order_id || order.id }));
        return order;
      });

      rawServiceOrders = ((osResult.data ?? []) as unknown as Array<{
        id: string;
        total: number | string;
        business_unit_id: string;
        customer_id?: string | null;
        created_at: string;
        updated_at?: string | null;
        billed_at?: string | null;
        service_order_statuses: { code: string };
      }>).map((os) => ({
        id: os.id,
        total: os.total,
        business_unit_id: os.business_unit_id,
        customer_id: os.customer_id,
        status_code: os.service_order_statuses.code,
        billed_at: os.billed_at,
        created_at: os.created_at,
        updated_at: os.updated_at,
      }));

      const inventoryStockMap = new Map<string, number>();
      for (const row of inventoryResult.data ?? []) {
        inventoryStockMap.set(row.product_id, Number(row.quantity) || 0);
        const min = Number((row.products as unknown as { minimum_stock: number })?.minimum_stock ?? 0);
        if (Number(row.quantity) <= min) {
          lowStockCount += 1;
        }
      }

      catalogProducts = ((productsResult.data ?? []) as unknown as Array<{
        id: string;
        name: string;
        sku: string | null;
        is_accessory?: boolean | null;
        minimum_stock?: number | null;
      }>).map((product) => ({
        id: product.id,
        name: product.name,
        sku: product.sku,
        is_accessory: Boolean(product.is_accessory),
        minimum_stock: product.minimum_stock ?? null,
        current_stock: inventoryStockMap.get(product.id) ?? 0,
      }));

      returnMovements = (returnsResult.data ?? []) as unknown as ReportReturnMovement[];
    }
  } catch {
    readFailure = true;
  }

  const unitSales = calculateUnitSales({
    unit: selectedUnit,
    sales: rawSales,
    onlineOrders: rawOrders,
    serviceOrders: rawServiceOrders,
    from,
    to,
    readFailure,
  });

  const counterAccessoriesReport = buildCounterAccessoriesReport({
    sales: rawSales,
    saleItems,
    products: catalogProducts,
    returnMovements,
    scopedUnitId: unitId,
    from,
    to,
  });

  const replenishmentRankingReport = buildReplenishmentRankingReport({
    sales: rawSales,
    saleItems,
    onlineOrders: rawOrders,
    onlineOrderItems,
    products: catalogProducts,
    returnMovements,
    scopedUnitId: unitId,
    from,
    to,
  });

  const averageTicket =
    unitSales.totalOperations > 0 ? unitSales.totalSales / unitSales.totalOperations : 0;

  const params = new URLSearchParams({ scope: selectedUnit.id, from, to });

  return (
    <>
      <PageHeader
        title="Relatórios"
        description={`Indicadores operacionais e ranking de reposição de ${selectedUnit.name}.`}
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
            Ambiente ativo
            <select
              name="scope"
              defaultValue={selectedUnit.id}
              className="mt-2 h-10 w-full rounded-lg border bg-white px-3"
            >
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

      {readFailure && (
        <Card className="border-red-200 bg-red-50 p-4 text-red-800">
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-5 w-5 text-red-600" />
            Falha na leitura dos indicadores
          </div>
          <p className="mt-1 text-sm text-red-700">
            Não foi possível carregar com precisão todos os registros deste período. Os valores abaixo não devem ser considerados zero confirmado.
          </p>
        </Card>
      )}

      {/* Indicadores: Vendas da unidade */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link href={`/vendas?from=${from}&to=${to}`} className="block transition hover:opacity-90">
          <Metric
            icon={<TrendingUp />}
            label="Vendas da unidade"
            value={readFailure ? "Falha na leitura" : formatCurrency(unitSales.totalSales)}
          />
        </Link>
        <Link
          href={
            selectedUnit.type === "TECHNICAL_ASSISTANCE"
              ? `/ordens-de-servico?status=FATURADO&from=${from}&to=${to}`
              : `/vendas?from=${from}&to=${to}`
          }
          className="block transition hover:opacity-90"
        >
          <Metric
            icon={<Receipt />}
            label="Operações concluídas"
            value={readFailure ? "—" : String(unitSales.totalOperations)}
          />
        </Link>
        <Card className="p-5">
          <span className="text-primary"><Receipt /></span>
          <p className="mt-3 text-sm text-muted">Ticket médio</p>
          <p className="mt-1 text-2xl font-bold">{readFailure ? "—" : formatCurrency(averageTicket)}</p>
        </Card>
        <Link href="/estoque" className="block transition hover:opacity-90">
          <Metric
            icon={<PackageMinus />}
            label="Produtos no mínimo ou abaixo"
            value={String(lowStockCount)}
          />
        </Link>
      </section>

      {/* Relatório 1: Acessórios vendidos no balcão */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-emerald-50 p-2.5 text-emerald-700">
              <ShoppingBag className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-semibold">Acessórios vendidos no balcão</h2>
              <p className="text-xs text-muted">
                Vendas presenciais no PDV de {selectedUnit.name} ({from} a {to}). Exclui delivery e materiais de O.S.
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

      {/* Relatório 2: Ranking para reposição */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b px-5 py-4">
          <div className="flex items-center gap-3">
            <span className="rounded-lg bg-blue-50 p-2.5 text-blue-700">
              <Award className="h-5 w-5" />
            </span>
            <div>
              <h2 className="font-semibold">Ranking de produtos para reposição</h2>
              <p className="text-xs text-muted">
                Ambiente ativo: {selectedUnit.name} ({from} a {to}). Exibe quantidade líquida vendida, saldo atual e estoque mínimo.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <div>
              <span className="text-muted">Total comercializado: </span>
              <strong>{replenishmentRankingReport.totalQuantity} un.</strong>
            </div>
            <div>
              <span className="text-muted">Receita líquida: </span>
              <strong>{formatCurrency(replenishmentRankingReport.totalAmount)}</strong>
            </div>
          </div>
        </div>
        {replenishmentRankingReport.rows.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                <tr>
                  <th className="px-5 py-3">Posição</th>
                  <th className="px-5 py-3">Produto</th>
                  <th className="px-5 py-3">SKU</th>
                  <th className="px-5 py-3 text-right">Qtd. vendida</th>
                  <th className="px-5 py-3 text-right">Saldo atual</th>
                  <th className="px-5 py-3 text-right">Estoque mínimo</th>
                  <th className="px-5 py-3 text-right">Valor líquido</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {replenishmentRankingReport.rows.map((row) => (
                  <tr key={row.productId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3.5">
                      <Badge tone={row.rank <= 3 ? "success" : "neutral"}>#{row.rank}</Badge>
                    </td>
                    <td className="px-5 py-3.5 font-medium">
                      {row.productName}
                      {row.isAccessory && (
                        <span className="ml-2 inline-flex items-center rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                          Acessório
                        </span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-muted">{row.sku}</td>
                    <td className="px-5 py-3.5 text-right font-semibold">{row.netQuantity} un.</td>
                    <td className="px-5 py-3.5 text-right">{row.currentStock} un.</td>
                    <td className="px-5 py-3.5 text-right text-muted">
                      {row.minimumStock !== null ? `${row.minimumStock} un.` : "—"}
                    </td>
                    <td className="px-5 py-3.5 text-right font-semibold">{formatCurrency(row.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t bg-slate-50 font-semibold">
                <tr>
                  <td className="px-5 py-3" colSpan={3}>
                    Total do ambiente ativo
                  </td>
                  <td className="px-5 py-3 text-right">{replenishmentRankingReport.totalQuantity} un.</td>
                  <td className="px-5 py-3 text-right" colSpan={2}>—</td>
                  <td className="px-5 py-3 text-right">{formatCurrency(replenishmentRankingReport.totalAmount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Nenhum produto comercializado no período"
            description="Não foram encontradas vendas concluídas para este ambiente e período."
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

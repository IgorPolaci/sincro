import Link from "next/link";
import { Activity, AlertTriangle, ArrowRight, Award, Download, PackageMinus, Receipt, ShoppingBag, TrendingUp, Wrench } from "lucide-react";
import { z } from "zod";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  attachBillingDates,
  buildCounterAccessoriesReport,
  buildReplenishmentRankingReport,
  calculateUnitSales,
  chunkIds,
  getLocalDateString,
  resolveAuthorizedReportScope,
  type ReportCounterSale,
  type ReportCounterSaleItem,
  type ReportOnlineOrder,
  type ReportOnlineOrderItem,
  type ReportProductCatalogItem,
  type ReportReturnMovement,
  type ReportServiceOrder,
  type ReportServiceOrderStatusHistory,
} from "@/features/reports/calculate";
import { getBusinessUnitContext } from "@/lib/business-units";
import { getMyPermissions, requireAccess } from "@/lib/access";
import { canAccessRoute } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";

const filtersSchema = z.object({
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
});

export const metadata = { title: "Relatórios" };

function logReportQueryError(
  table: string,
  error: { code?: string | null; message?: string | null },
) {
  console.error("[relatorios] Falha na consulta", {
    table,
    code: error.code ?? "UNKNOWN",
    message: error.message ?? "Erro desconhecido",
  });
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireAccess("report.view");
  const raw = await searchParams;
  const now = new Date();
  const todayLocal = getLocalDateString(now);
  const startDefault = `${todayLocal.slice(0, 7)}-01`;
  const parsed = filtersSchema.parse(raw);
  const from = parsed.from ?? startDefault;
  const to = parsed.to ?? todayLocal;

  const [supabase, { current, units }, grantedPermissions] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
    getMyPermissions(),
  ]);
  const canViewMonitoring = canAccessRoute("/monitoramento", grantedPermissions);

  const reportScope = resolveAuthorizedReportScope({
    scope: "current",
    current,
    units,
  });

  const selectedUnit = reportScope.selectedUnit;
  if (!selectedUnit) {
    return (
      <>
        <PageHeader
          title="Relatórios"
          description="Indicadores operacionais e de reposição do ambiente ativo."
        />
        <Card className="p-10">
          <EmptyState
            title="Nenhuma unidade selecionada"
            description="Selecione um ambiente operacional para visualizar os relatórios."
          />
        </Card>
      </>
    );
  }

  const unitId = selectedUnit.id;
  const isAssistance = selectedUnit.type === "TECHNICAL_ASSISTANCE";
  const isDelivery = selectedUnit.type === "STORE_DELIVERY";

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
  const emptySingleResult = Promise.resolve({ data: null as { id: string } | null, error: null });

  try {
    const [
      salesResult,
      ordersResult,
      osResult,
      billedStatusResult,
      inventoryResult,
      productsResult,
      returnsResult,
    ] = await Promise.all([
      supabase
        .from("sales")
        .select(
          "id,business_unit_id,customer_id,status,subtotal,discount,total,created_at,sale_items(id,sale_id,product_id,product_name,sku,quantity,unit_price,discount,total)",
        )
        .eq("business_unit_id", unitId)
        .gte("created_at", `${from}T00:00:00-03:00`)
        .lte("created_at", `${to}T23:59:59.999-03:00`),

      isDelivery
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

      isAssistance
        ? supabase
            .from("service_orders")
            .select(
              "id,total,business_unit_id,customer_id,created_at,updated_at,service_order_statuses!inner(code)",
            )
            .in("service_order_statuses.code", ["FATURADO", "FECHADO"])
            .eq("business_unit_id", unitId)
        : emptyAsyncResult,

      isAssistance
        ? supabase
            .from("service_order_statuses")
            .select("id")
            .eq("business_unit_id", unitId)
            .eq("code", "FATURADO")
            .maybeSingle()
        : emptySingleResult,

      supabase
        .from("inventory")
        .select("product_id,quantity,products!inner(id,minimum_stock,is_variation_parent,deleted_at)")
        .eq("business_unit_id", unitId)
        .eq("products.is_variation_parent", false)
        .is("products.deleted_at", null),

      supabase
        .from("products")
        .select("id,name,sku,is_accessory,is_variation_parent,minimum_stock")
        .eq("business_unit_id", unitId)
        .is("deleted_at", null),

      supabase
        .from("inventory_movements")
        .select("business_unit_id,product_id,type,quantity,reference_type,reference_id,created_at")
        .eq("business_unit_id", unitId)
        .in("type", ["RETURN"])
        .in("reference_type", isDelivery ? ["SALE", "ONLINE_ORDER"] : ["SALE"]),
    ]);

    const queryChecks: Array<{
      table: string;
      error: { code?: string | null; message?: string | null } | null;
    }> = [
      { table: "sales", error: salesResult.error },
      { table: "online_orders", error: ordersResult.error },
      { table: "service_orders", error: osResult.error },
      { table: "service_order_statuses", error: billedStatusResult.error },
      { table: "inventory", error: inventoryResult.error },
      { table: "products", error: productsResult.error },
      { table: "inventory_movements", error: returnsResult.error },
    ];

    for (const check of queryChecks) {
      if (check.error) {
        logReportQueryError(check.table, check.error);
        readFailure = true;
      }
    }

    if (!readFailure) {
      rawSales = ((salesResult.data ?? []) as unknown as (ReportCounterSale & {
        sale_items?: ReportCounterSaleItem[] | null;
      })[]).map((sale) => {
        const items = sale.sale_items ?? [];
        items.forEach((it) => saleItems.push({ ...it, sale_id: it.sale_id || sale.id }));
        return sale;
      });

      if (isDelivery) {
        rawOrders = ((ordersResult.data ?? []) as unknown as (ReportOnlineOrder & {
          online_order_items?: ReportOnlineOrderItem[] | null;
        })[]).map((order) => {
          const items = order.online_order_items ?? [];
          items.forEach((it) => onlineOrderItems.push({ ...it, order_id: it.order_id || order.id }));
          return order;
        });
      }

      if (isAssistance) {
        const mappedServiceOrders: ReportServiceOrder[] = (
          (osResult.data ?? []) as unknown as Array<{
            id: string;
            total: number | string;
            business_unit_id: string;
            customer_id?: string | null;
            created_at: string;
            updated_at?: string | null;
            service_order_statuses: { code: string };
          }>
        ).map((os) => ({
          id: os.id,
          total: os.total,
          business_unit_id: os.business_unit_id,
          customer_id: os.customer_id,
          status_code: os.service_order_statuses.code,
          created_at: os.created_at,
          updated_at: os.updated_at,
        }));

        const billedStatusId = billedStatusResult.data?.id;
        if (mappedServiceOrders.length > 0 && billedStatusId) {
          const batches = chunkIds(
            mappedServiceOrders.map((os) => os.id),
            200,
          );
          const historyResults = await Promise.all(
            batches.map((batch) =>
              supabase
                .from("service_order_status_history")
                .select("service_order_id,changed_at")
                .eq("business_unit_id", unitId)
                .eq("to_status_id", billedStatusId)
                .in("service_order_id", batch),
            ),
          );

          const allHistoryRows: ReportServiceOrderStatusHistory[] = [];
          for (const historyResult of historyResults) {
            if (historyResult.error) {
              logReportQueryError("service_order_status_history", historyResult.error);
              readFailure = true;
              break;
            }
            for (const row of historyResult.data ?? []) {
              allHistoryRows.push({
                service_order_id: row.service_order_id,
                changed_at: row.changed_at,
              });
            }
          }

          if (!readFailure) {
            rawServiceOrders = attachBillingDates(mappedServiceOrders, allHistoryRows);
          }
        } else {
          rawServiceOrders = attachBillingDates(mappedServiceOrders, []);
        }
      }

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
        is_variation_parent?: boolean | null;
        minimum_stock?: number | null;
      }>)
        .filter((product) => !product.is_variation_parent)
        .map((product) => ({
        id: product.id,
        business_unit_id: unitId,
        name: product.name,
        sku: product.sku,
        is_accessory: Boolean(product.is_accessory),
        minimum_stock: product.minimum_stock ?? null,
        current_stock: inventoryStockMap.get(product.id) ?? 0,
      }));

      returnMovements = (returnsResult.data ?? []) as unknown as ReportReturnMovement[];
    }
  } catch (error) {
    console.error("[relatorios] Erro inesperado na leitura dos indicadores", {
      message: error instanceof Error ? error.message : "Erro desconhecido",
    });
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
    unit: selectedUnit,
    from,
    to,
  });

  const averageTicket =
    unitSales.totalOperations > 0 ? unitSales.totalSales / unitSales.totalOperations : 0;

  const params = new URLSearchParams({ from, to });

  return (
    <>
      <PageHeader
        title="Relatórios"
        description={`Indicadores operacionais e ranking de reposição de ${selectedUnit.name}.`}
        action={
          <Link
            href={`/api/relatorios/vendas.csv?${params}`}
            className="bg-primary inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white"
          >
            <Download className="h-4 w-4" />
            Exportar CSV
          </Link>
        }
      />

      <Card className="p-5">
        <form className="grid gap-4 sm:grid-cols-3 sm:items-end">
          <label className="text-sm font-medium">
            De
            <input name="from" type="date" defaultValue={from} className="mt-2 h-10 w-full rounded-lg border bg-white px-3" />
          </label>
          <label className="text-sm font-medium">
            Até
            <input name="to" type="date" defaultValue={to} className="mt-2 h-10 w-full rounded-lg border bg-white px-3" />
          </label>
          <button className="h-10 rounded-lg border bg-white px-4 text-sm font-semibold">
            Aplicar filtros
          </button>
        </form>
      </Card>

      {isAssistance && (
        <div className={`grid gap-4 ${canViewMonitoring ? "lg:grid-cols-2" : ""}`}>
          <Link href={`/relatorios/assistencia?${params}`} className="block transition hover:opacity-95">
            <Card className="border-primary/30 bg-primary/5 flex h-full items-center justify-between gap-4 p-5">
              <div className="flex items-center gap-3">
                <span className="border-primary/30 bg-primary/10 text-primary inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border">
                  <Wrench className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-foreground font-semibold">Relatórios da Assistência Técnica</h2>
                  <p className="text-muted text-sm">
                    Pontualidade, tempo por etapa, garantia, defeitos, orçamentos, lucro e reposição.
                  </p>
                </div>
              </div>
              <span className="text-primary inline-flex items-center gap-1 text-sm font-semibold whitespace-nowrap">
                Abrir painel
                <ArrowRight className="h-4 w-4" />
              </span>
            </Card>
          </Link>

          {canViewMonitoring && (
            <Link href="/monitoramento" className="block transition hover:opacity-95">
              <Card className="border-border bg-surface-elevated/40 flex h-full items-center justify-between gap-4 p-5">
                <div className="flex items-center gap-3">
                  <span className="border-primary/30 bg-primary/10 text-primary inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border">
                    <Activity className="h-5 w-5" />
                  </span>
                  <div>
                    <h2 className="text-foreground font-semibold">Painel de Monitoramento</h2>
                    <p className="text-muted text-sm">
                      Funil ao vivo, entregas, retiradas, triagem, travadas na bancada e peças em falta.
                    </p>
                  </div>
                </div>
                <span className="text-primary inline-flex items-center gap-1 text-sm font-semibold whitespace-nowrap">
                  Monitorar
                  <ArrowRight className="h-4 w-4" />
                </span>
              </Card>
            </Link>
          )}
        </div>
      )}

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
            isAssistance
              ? "/ordens-de-servico?status=FATURADO"
              : `/pedidos?visualizacao=historico&status=DELIVERED&from=${from}&to=${to}`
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
          <span className="text-primary">
            <Receipt />
          </span>
          <p className="text-muted mt-3 text-sm">Ticket médio</p>
          <p className="mt-1 text-2xl font-bold">{readFailure ? "—" : formatCurrency(averageTicket)}</p>
        </Card>
        <Link href="/estoque" className="block transition hover:opacity-90">
          <Metric
            icon={<PackageMinus />}
            label="Produtos no mínimo ou abaixo"
            value={readFailure ? "—" : String(lowStockCount)}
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
              <p className="text-muted text-xs">
                Vendas presenciais no PDV de {selectedUnit.name} ({from} a {to}).{" "}
                {isAssistance ? "Exclui materiais de O.S." : "Exclui pedidos online."}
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
                    <td className="text-muted px-5 py-3.5">{row.sku}</td>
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
              <p className="text-muted text-xs">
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
                    <td className="text-muted px-5 py-3.5">{row.sku}</td>
                    <td className="px-5 py-3.5 text-right font-semibold">{row.netQuantity} un.</td>
                    <td className="px-5 py-3.5 text-right">{row.currentStock} un.</td>
                    <td className="text-muted px-5 py-3.5 text-right">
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
                  <td className="px-5 py-3 text-right" colSpan={2}>
                    —
                  </td>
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
      <p className="text-muted mt-3 text-sm">{label}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
    </Card>
  );
}

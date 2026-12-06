import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { CLOSED_STATUS_CODES } from "@/features/service-orders/dashboard-config";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import {
  computeShortages,
  type ShortageOpenOrderInput,
  type ShortagePendingPartInput,
} from "@/features/service-orders/reports/shortages";

type RawOpenOrderRow = {
  id: string | null;
  number: string | null;
  status_code: string | null;
  status_entered_at: string | null;
  estimated_delivery_at: string | null;
  total: number | null;
  customers: { name: string } | null;
};

export async function GET() {
  if (!(await hasAccess("report.view"))) {
    return new Response("Acesso negado", { status: 403 });
  }

  const [supabase, { current }] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return new Response("Selecione a unidade Assistência Técnica", { status: 400 });
  }

  const audit = await supabase.rpc("record_report_export", {
    p_report: "assistencia_pecas_falta",
    p_filters: {
      business_unit_id: current.id,
    },
  });
  if (audit.error) {
    return new Response("Acesso negado", { status: 403 });
  }

  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;
  const { data: openOrdersData, error } = await supabase
    .from("service_order_lifecycle")
    .select(
      "id,number,status_code,status_entered_at,estimated_delivery_at,total,customers(name)",
    )
    .eq("business_unit_id", current.id)
    .not("status_code", "in", closedInFilter)
    .limit(1000);

  if (error) {
    return new Response("Falha na leitura dos dados para exportação", { status: 500 });
  }

  const openOrders: ShortageOpenOrderInput[] = (
    (openOrdersData ?? []) as unknown as RawOpenOrderRow[]
  )
    .filter((row) => Boolean(row.id && row.number && row.status_code))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      customer_name: row.customers?.name ?? "Cliente não identificado",
      status_code: row.status_code!,
      status_entered_at: row.status_entered_at,
      estimated_delivery_at: row.estimated_delivery_at,
      total: row.total,
    }));

  const openIds = openOrders.map((o) => o.id);
  let pendingParts: ShortagePendingPartInput[] = [];
  const inventoryMap = new Map<string, number>();

  if (openIds.length > 0) {
    const { data: partsData } = await supabase
      .from("service_order_parts")
      .select("service_order_id,product_id,product_name,sku,quantity,inventory_applied")
      .eq("business_unit_id", current.id)
      .eq("inventory_applied", false)
      .is("removed_at", null)
      .in("service_order_id", openIds.slice(0, 500));

    pendingParts = (partsData ?? []) as ShortagePendingPartInput[];
    const productIds = Array.from(new Set(pendingParts.map((p) => p.product_id)));

    if (productIds.length > 0) {
      const { data: invData } = await supabase
        .from("inventory")
        .select("product_id,quantity")
        .eq("business_unit_id", current.id)
        .in("product_id", productIds);

      for (const inv of invData ?? []) {
        inventoryMap.set(inv.product_id, Number(inv.quantity ?? 0));
      }
    }
  }

  const report = computeShortages({
    openOrders,
    pendingParts,
    inventoryByProductId: inventoryMap,
  });

  const csvRows = report.items.map((item) => [
    item.productName,
    item.sku,
    String(item.totalDemand),
    String(item.currentStock),
    String(item.shortage),
    String(item.blockedOrdersCount),
    item.blockedRevenueTotal.toFixed(2).replace(".", ","),
    item.oldestWaitingDays !== null ? String(item.oldestWaitingDays) : "",
    item.nearestDeadlineAt ?? "",
    item.isUrgent ? "Sim" : "Não",
  ]);

  return buildCsvResponse(
    [
      "Peça",
      "SKU",
      "Demanda",
      "Estoque atual",
      "Faltante",
      "O.S. travadas",
      "Valor travado",
      "Maior espera (dias)",
      "Prazo mais próximo",
      "Urgente",
    ],
    csvRows,
    "pecas-em-falta.csv",
  );
}

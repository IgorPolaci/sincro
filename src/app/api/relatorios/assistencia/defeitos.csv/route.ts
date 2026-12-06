import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { daysBetween } from "@/features/service-orders/dashboard-utils";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import {
  buildDefectsReport,
  type DefectOrderInput,
  type UsedPartInput,
} from "@/features/service-orders/reports/defects";
import { parseAssistanceReportFilters } from "@/features/service-orders/reports/filters";

type RawOrderRow = {
  id: string;
  reported_defect: string;
  brand_name: string | null;
  model_name: string | null;
  equipment_name: string;
  service_order_statuses: { code: string } | null;
};

export async function GET(request: Request) {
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

  const rawParams = Object.fromEntries(new URL(request.url).searchParams);
  const filters = parseAssistanceReportFilters(rawParams);

  const audit = await supabase.rpc("record_report_export", {
    p_report: "assistencia_defeitos_pecas",
    p_filters: {
      business_unit_id: current.id,
      from: filters.from,
      to: filters.to,
      tecnico: filters.tecnico ?? null,
    },
  });
  if (audit.error) {
    return new Response("Acesso negado", { status: 403 });
  }

  let ordersQuery = supabase
    .from("service_orders")
    .select(
      "id,reported_defect,brand_name,model_name,equipment_name,service_order_statuses!inner(code)",
    )
    .eq("business_unit_id", current.id)
    .gte("created_at", filters.fromIso)
    .lte("created_at", filters.toIso)
    .limit(2000);

  if (filters.tecnico) {
    ordersQuery =
      filters.tecnico === "none"
        ? ordersQuery.is("assigned_technician_id", null)
        : ordersQuery.eq("assigned_technician_id", filters.tecnico);
  }

  const { data: ordersData, error: ordersError } = await ordersQuery;
  if (ordersError) {
    return new Response("Falha na leitura dos dados para exportação", { status: 500 });
  }

  const orders: DefectOrderInput[] = (
    (ordersData ?? []) as unknown as RawOrderRow[]
  ).map((row) => ({
    id: row.id,
    reported_defect: row.reported_defect,
    brand_name: row.brand_name,
    model_name: row.model_name,
    equipment_name: row.equipment_name,
    status_code: row.service_order_statuses?.code ?? "",
  }));

  const orderIds = orders.map((o) => o.id);
  let parts: UsedPartInput[] = [];
  const inventoryMap = new Map<string, number>();

  if (orderIds.length > 0) {
    const { data: partsData } = await supabase
      .from("service_order_parts")
      .select("product_id,product_name,sku,quantity")
      .eq("business_unit_id", current.id)
      .is("removed_at", null)
      .in("service_order_id", orderIds.slice(0, 500));

    parts = (partsData ?? []) as UsedPartInput[];
    const productIds = Array.from(new Set(parts.map((p) => p.product_id)));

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

  const periodWeeks = Math.max(1, daysBetween(filters.start, filters.end)) / 7;
  const report = buildDefectsReport({
    orders,
    parts,
    inventoryByProductId: inventoryMap,
    periodWeeks,
  });

  const csvRows = report.partsUsage.map((p) => [
    p.productName,
    p.sku,
    p.quantityUsed.toFixed(2).replace(".", ","),
    p.weeklyAvg.toFixed(2).replace(".", ","),
    p.currentStock.toFixed(2).replace(".", ","),
    p.coverageWeeks !== null ? p.coverageWeeks.toFixed(1).replace(".", ",") : "",
    p.status === "repor"
      ? "Repor"
      : p.status === "excesso"
        ? "Excesso"
        : "Normal",
  ]);

  return buildCsvResponse(
    [
      "Peça",
      "SKU",
      "Qtd usada",
      "Média semanal",
      "Estoque atual",
      "Cobertura (semanas)",
      "Situação",
    ],
    csvRows,
    `defeitos-pecas-${filters.from}-${filters.to}.csv`,
  );
}

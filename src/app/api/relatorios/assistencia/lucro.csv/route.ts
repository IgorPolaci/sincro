import { getMyPermissions, hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasPermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import { parseAssistanceReportFilters } from "@/features/service-orders/reports/filters";
import type { ProfitInputRow } from "@/features/service-orders/reports/profit";

export async function GET(request: Request) {
  if (!(await hasAccess("report.view"))) {
    return new Response("Acesso negado", { status: 403 });
  }

  const perms = await getMyPermissions();
  if (!hasPermissionRequirement(perms, ["finance.view", "report.view"])) {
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
    p_report: "assistencia_lucro",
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

  const { data, error } = await supabase.rpc("service_order_profit", {
    p_business_unit_id: current.id,
    p_from: filters.fromIso,
    p_to: filters.toIso,
  });

  if (error) {
    return new Response("Falha na leitura dos dados para exportação", { status: 500 });
  }

  const rows = ((data ?? []) as ProfitInputRow[]).filter((row) =>
    filters.tecnico
      ? filters.tecnico === "none"
        ? row.assigned_technician_id === null
        : row.assigned_technician_id === filters.tecnico
      : true,
  );

  const csvRows = rows.map((row) => {
    const rev = Math.max(0, Number(row.revenue ?? 0));
    const cost = Math.max(0, Number(row.parts_cost ?? 0));
    const profit = rev - cost;
    const margin = rev > 0 ? ((profit / rev) * 100).toFixed(1).replace(".", ",") : "";

    return [
      row.number,
      row.customer_name,
      row.equipment_name,
      row.technician_name,
      row.delivered_at,
      rev.toFixed(2).replace(".", ","),
      cost.toFixed(2).replace(".", ","),
      profit.toFixed(2).replace(".", ","),
      margin,
    ];
  });

  return buildCsvResponse(
    [
      "O.S.",
      "Cliente",
      "Equipamento",
      "Técnico",
      "Entregue em",
      "Receita",
      "Custo peças",
      "Lucro bruto",
      "Margem (%)",
    ],
    csvRows,
    `lucro-os-${filters.from}-${filters.to}.csv`,
  );
}

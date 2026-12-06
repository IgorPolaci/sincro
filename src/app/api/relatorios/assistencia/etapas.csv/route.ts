import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { formatDurationDH } from "@/features/service-orders/dashboard-utils";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import { parseAssistanceReportFilters } from "@/features/service-orders/reports/filters";
import {
  summarizeStages,
  type StageDurationRow,
} from "@/features/service-orders/reports/stages";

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
    p_report: "assistencia_etapas",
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

  const { data, error } = await supabase.rpc("service_order_stage_durations", {
    p_business_unit_id: current.id,
    p_from: filters.fromIso,
    p_to: filters.toIso,
  });

  if (error) {
    return new Response("Falha na leitura dos dados para exportação", { status: 500 });
  }

  const rawRows = (data ?? []) as StageDurationRow[];
  const filteredRows = filters.tecnico
    ? rawRows.filter((row) =>
        filters.tecnico === "none"
          ? row.assigned_technician_id === null
          : row.assigned_technician_id === filters.tecnico,
      )
    : rawRows;

  const summary = summarizeStages(filteredRows);

  const csvRows = summary.stages.map((stage) => [
    stage.label,
    String(stage.passages),
    String(stage.openPassages),
    stage.avgHours.toFixed(2).replace(".", ","),
    formatDurationDH(stage.avgHours),
    stage.medianHours.toFixed(2).replace(".", ","),
    stage.p90Hours.toFixed(2).replace(".", ","),
    stage.isBottleneck ? "Sim" : "Não",
  ]);

  return buildCsvResponse(
    [
      "Etapa",
      "Passagens",
      "Em aberto",
      "Média (h)",
      "Média formatada",
      "Mediana (h)",
      "P90 (h)",
      "Gargalo",
    ],
    csvRows,
    `etapas-${filters.from}-${filters.to}.csv`,
  );
}

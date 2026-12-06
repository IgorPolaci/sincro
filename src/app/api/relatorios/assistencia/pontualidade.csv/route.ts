import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { DELIVERED_STATUS_CODES } from "@/features/service-orders/dashboard-config";
import {
  SP_TIMEZONE,
  daysBetween,
} from "@/features/service-orders/dashboard-utils";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import { parseAssistanceReportFilters } from "@/features/service-orders/reports/filters";

type RawCsvRow = {
  number: string | null;
  equipment_name: string | null;
  delivered_at: string | null;
  estimated_delivery_at: string | null;
  customers: { name: string } | null;
  profiles: { name: string } | null;
};

function formatDateSP(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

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
    p_report: "assistencia_pontualidade",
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

  let query = supabase
    .from("service_order_lifecycle")
    .select(
      "number,equipment_name,delivered_at,estimated_delivery_at,customers(name),profiles(name)",
    )
    .eq("business_unit_id", current.id)
    .in("status_code", [...DELIVERED_STATUS_CODES])
    .gte("delivered_at", filters.fromIso)
    .lte("delivered_at", filters.toIso)
    .order("delivered_at", { ascending: true })
    .limit(5000);

  if (filters.tecnico) {
    query =
      filters.tecnico === "none"
        ? query.is("assigned_technician_id", null)
        : query.eq("assigned_technician_id", filters.tecnico);
  }

  const { data, error } = await query;
  if (error) {
    return new Response("Falha na leitura dos dados para exportação", { status: 500 });
  }

  const rows = (data ?? []) as unknown as RawCsvRow[];
  const csvRows = rows.map((row) => {
    const due = row.estimated_delivery_at ? new Date(row.estimated_delivery_at) : null;
    const delivered = row.delivered_at ? new Date(row.delivered_at) : null;
    const hasDue = due !== null && !Number.isNaN(due.getTime());
    const hasDelivered = delivered !== null && !Number.isNaN(delivered.getTime());

    let statusPrazo = "Sem prazo";
    let atrasoDias = "0";

    if (hasDue && hasDelivered) {
      if (delivered.getTime() <= due.getTime()) {
        statusPrazo = "No prazo";
      } else {
        statusPrazo = "Atrasada";
        atrasoDias = daysBetween(due, delivered).toFixed(1).replace(".", ",");
      }
    }

    return [
      row.number ?? "",
      row.customers?.name ?? "Cliente não identificado",
      row.equipment_name ?? "",
      row.profiles?.name ?? "Sem técnico",
      formatDateSP(row.estimated_delivery_at),
      formatDateSP(row.delivered_at),
      statusPrazo,
      atrasoDias,
    ];
  });

  return buildCsvResponse(
    [
      "O.S.",
      "Cliente",
      "Equipamento",
      "Técnico",
      "Prazo previsto",
      "Entregue em",
      "Situação",
      "Dias de atraso",
    ],
    csvRows,
    `pontualidade-${filters.from}-${filters.to}.csv`,
  );
}

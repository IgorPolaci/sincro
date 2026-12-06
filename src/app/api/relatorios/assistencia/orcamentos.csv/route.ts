import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import { parseAssistanceReportFilters } from "@/features/service-orders/reports/filters";
import { parseRefusalReason } from "@/features/service-orders/reports/quotes";

type RawQuoteCsvRow = {
  number: string | null;
  approval_requested_at: string | null;
  approved_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  total: number | null;
  customers: { name: string } | null;
  profiles: { name: string } | null;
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
    p_report: "assistencia_orcamentos",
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
      "number,approval_requested_at,approved_at,cancelled_at,cancellation_reason,total,customers(name),profiles(name)",
    )
    .eq("business_unit_id", current.id)
    .not("approval_requested_at", "is", null)
    .gte("approval_requested_at", filters.fromIso)
    .lte("approval_requested_at", filters.toIso)
    .order("approval_requested_at", { ascending: true })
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

  const rows = (data ?? []) as unknown as RawQuoteCsvRow[];
  const csvRows = rows.map((row) => {
    const reqMs = row.approval_requested_at
      ? new Date(row.approval_requested_at).getTime()
      : NaN;
    const appMs = row.approved_at ? new Date(row.approved_at).getTime() : NaN;
    const canMs = row.cancelled_at ? new Date(row.cancelled_at).getTime() : NaN;

    const isApproved = !Number.isNaN(appMs) && appMs >= reqMs;
    const isRefused = !isApproved && !Number.isNaN(canMs) && canMs >= reqMs;
    const outcome = isApproved
      ? "Aprovado"
      : isRefused
        ? "Recusado"
        : "Pendente";

    return [
      row.number ?? "",
      row.customers?.name ?? "Cliente não identificado",
      row.profiles?.name ?? "Sem técnico",
      row.approval_requested_at ?? "",
      outcome,
      isRefused ? parseRefusalReason(row.cancellation_reason) : "",
      Number(row.total ?? 0)
        .toFixed(2)
        .replace(".", ","),
    ];
  });

  return buildCsvResponse(
    [
      "O.S.",
      "Cliente",
      "Técnico",
      "Enviado em",
      "Desfecho",
      "Motivo da recusa",
      "Valor",
    ],
    csvRows,
    `orcamentos-${filters.from}-${filters.to}.csv`,
  );
}

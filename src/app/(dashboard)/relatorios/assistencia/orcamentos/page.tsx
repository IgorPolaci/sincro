import Link from "next/link";
import {
  CheckCircle2,
  Clock,
  DollarSign,
  Download,
  TrendingDown,
  XCircle,
} from "lucide-react";
import { getMyPermissions } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasPermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { formatDurationDH } from "@/features/service-orders/dashboard-utils";
import { BarChart, type BarChartItem } from "@/features/service-orders/reports/bar-chart";
import {
  buildAssistanceReportQueryString,
  parseAssistanceReportFilters,
} from "@/features/service-orders/reports/filters";
import { KpiCard } from "@/features/service-orders/reports/kpi-card";
import {
  computeQuoteConversion,
  type QuoteBucketRow,
  type QuoteConversionInputRow,
  type QuoteTechRow,
} from "@/features/service-orders/reports/quotes";
import {
  ReportTable,
  type ReportTableColumn,
} from "@/features/service-orders/reports/report-table";

export const metadata = { title: "Conversão de orçamento · Relatórios da Assistência" };

type RawLifecycleQuoteRow = {
  id: string | null;
  number: string | null;
  assigned_technician_id: string | null;
  approval_requested_at: string | null;
  approved_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  total: number | null;
  profiles: { name: string } | null;
};

const decimalFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export default async function QuotesConversionReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [rawParams, supabase, { current }, grantedPermissions] = await Promise.all([
    searchParams,
    createClient(),
    getBusinessUnitContext(),
    getMyPermissions(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return null;
  }

  const canViewRevenue = hasPermissionRequirement(grantedPermissions, [
    "finance.view",
    "report.view",
  ]);
  const filters = parseAssistanceReportFilters(rawParams);

  let query = supabase
    .from("service_order_lifecycle")
    .select(
      "id,number,assigned_technician_id,approval_requested_at,approved_at,cancelled_at,cancellation_reason,total,profiles(name)",
    )
    .eq("business_unit_id", current.id)
    .not("approval_requested_at", "is", null)
    .gte("approval_requested_at", filters.fromIso)
    .lte("approval_requested_at", filters.toIso)
    .limit(2000);

  if (filters.tecnico) {
    query =
      filters.tecnico === "none"
        ? query.is("assigned_technician_id", null)
        : query.eq("assigned_technician_id", filters.tecnico);
  }

  const { data } = await query;
  const rows: QuoteConversionInputRow[] = (
    (data ?? []) as unknown as RawLifecycleQuoteRow[]
  )
    .filter((row) => Boolean(row.id && row.number))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      assigned_technician_id: row.assigned_technician_id,
      technician_name: row.profiles?.name ?? null,
      approval_requested_at: row.approval_requested_at,
      approved_at: row.approved_at,
      cancelled_at: row.cancelled_at,
      cancellation_reason: row.cancellation_reason,
      total: row.total,
    }));

  const report = computeQuoteConversion(rows, {
    start: filters.start,
    end: filters.end,
  });

  const queryString = buildAssistanceReportQueryString(filters);

  const reasonChartItems: BarChartItem[] = report.refusalReasons.map((r) => ({
    key: r.reason,
    label: `${r.reason} (${Math.round(r.pct)}%)`,
    segments: [{ key: "count", label: "Recusas", value: r.count, tone: "red" }],
  }));

  const techColumns: ReportTableColumn<QuoteTechRow>[] = [
    {
      key: "name",
      header: "Técnico",
      render: (row) => <span className="text-foreground font-semibold">{row.name}</span>,
    },
    { key: "sent", header: "Enviados", align: "right", render: (row) => row.sent },
    {
      key: "approved",
      header: "Aprovados",
      align: "right",
      render: (row) => <span className="text-emerald-300 font-semibold">{row.approved}</span>,
    },
    {
      key: "refused",
      header: "Recusados",
      align: "right",
      render: (row) => <span className="text-red-300">{row.refused}</span>,
    },
    {
      key: "pending",
      header: "Pendentes",
      align: "right",
      render: (row) => <span className="text-amber-300">{row.pending}</span>,
    },
    {
      key: "rate",
      header: "Conversão",
      align: "right",
      render: (row) =>
        row.conversionRatePct !== null
          ? `${decimalFormatter.format(row.conversionRatePct)}%`
          : "—",
    },
  ];

  const bucketColumns: ReportTableColumn<QuoteBucketRow>[] = [
    {
      key: "label",
      header: "Faixa de valor",
      render: (row) => <span className="text-foreground font-semibold">{row.label}</span>,
    },
    { key: "sent", header: "Enviados", align: "right", render: (row) => row.sent },
    {
      key: "approved",
      header: "Aprovados",
      align: "right",
      render: (row) => <span className="text-emerald-300 font-semibold">{row.approved}</span>,
    },
    {
      key: "refused",
      header: "Recusados",
      align: "right",
      render: (row) => <span className="text-red-300">{row.refused}</span>,
    },
    {
      key: "rate",
      header: "Conversão",
      align: "right",
      render: (row) =>
        row.conversionRatePct !== null
          ? `${decimalFormatter.format(row.conversionRatePct)}%`
          : "—",
    },
  ];

  const approvedPct = report.sent > 0 ? (report.approved / report.sent) * 100 : 0;
  const refusedPct = report.sent > 0 ? (report.refused / report.sent) * 100 : 0;
  const pendingPct = report.sent > 0 ? (report.pending / report.sent) * 100 : 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted text-xs">
          Coorte de orçamentos enviados para aprovação entre {filters.from} e {filters.to}.
        </p>
        <Link
          href={`/api/relatorios/assistencia/orcamentos.csv?${queryString}`}
          className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </Link>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          label="Taxa de conversão"
          value={
            report.conversionRatePct !== null
              ? `${decimalFormatter.format(report.conversionRatePct)}%`
              : "—"
          }
          helper={`${report.approved} de ${report.sent} aprovados`}
          tone="emerald"
          icon={CheckCircle2}
        />

        <KpiCard
          label="Taxa de recusa"
          value={
            report.refusalRatePct !== null
              ? `${decimalFormatter.format(report.refusalRatePct)}%`
              : "—"
          }
          helper={`${report.refused} recusado(s)`}
          tone={report.refused > 0 ? "red" : "default"}
          icon={XCircle}
        />

        <KpiCard
          label="Tempo médio de decisão"
          value={formatDurationDH(report.avgDecisionHours)}
          helper="Do envio à aprovação/recusa"
          tone="cyan"
          icon={Clock}
        />

        {canViewRevenue && (
          <>
            <KpiCard
              label="Ticket aprovado vs recusado"
              value={
                report.avgApprovedTicket !== null
                  ? formatCurrency(report.avgApprovedTicket)
                  : "—"
              }
              helper={`Recusado: ${
                report.avgRefusedTicket !== null
                  ? formatCurrency(report.avgRefusedTicket)
                  : "—"
              }`}
              tone="default"
              icon={DollarSign}
            />

            <KpiCard
              label="Valor perdido em recusas"
              value={formatCurrency(report.lostRevenueTotal)}
              helper="Soma dos orçamentos recusados"
              tone={report.lostRevenueTotal > 0 ? "red" : "default"}
              icon={TrendingDown}
            />
          </>
        )}
      </section>

      {/* Funil horizontal Enviados -> Aprovados / Recusados / Pendentes */}
      <section className="bg-card border-border rounded-2xl border p-4 shadow-sm sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-foreground text-sm font-bold sm:text-base">
              Funil de decisão ({report.sent} enviados)
            </h2>
            <p className="text-muted text-xs">
              Distribuição dos desfechos da coorte
            </p>
          </div>
          <div className="flex flex-wrap gap-3 text-xs">
            <span className="text-emerald-300 font-semibold">
              Aprovados: {report.approved}
            </span>
            <span className="text-red-300 font-semibold">
              Recusados: {report.refused}
            </span>
            <span className="text-amber-300 font-semibold">
              Pendentes: {report.pending}
            </span>
          </div>
        </div>

        <div className="bg-surface flex h-5 w-full overflow-hidden rounded-full">
          {report.sent > 0 && (
            <>
              <div
                style={{ width: `${approvedPct}%` }}
                title={`Aprovados: ${report.approved}`}
                className="h-full bg-emerald-400"
              />
              <div
                style={{ width: `${refusedPct}%` }}
                title={`Recusados: ${report.refused}`}
                className="h-full bg-red-400"
              />
              <div
                style={{ width: `${pendingPct}%` }}
                title={`Pendentes: ${report.pending}`}
                className="h-full bg-amber-400"
              />
            </>
          )}
        </div>
      </section>

      <BarChart
        title="Motivos de recusa"
        subtitle="Extraído das recusas registradas no sistema"
        items={reasonChartItems}
        emptyTitle="Nenhuma recusa registrada no período"
        emptyDescription="Quando um orçamento for recusado, o motivo aparecerá aqui."
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportTable
          title="Conversão por técnico"
          columns={techColumns}
          rows={report.byTechnician}
          getRowKey={(row) => row.technicianId ?? "none"}
        />

        <ReportTable
          title="Conversão por faixa de valor"
          columns={bucketColumns}
          rows={report.byValueBucket}
          getRowKey={(row) => row.id}
        />
      </div>
    </div>
  );
}

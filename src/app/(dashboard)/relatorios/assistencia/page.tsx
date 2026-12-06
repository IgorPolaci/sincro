import Link from "next/link";
import {
  AlertTriangle,
  CalendarX2,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  PackageCheck,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import {
  CLOSED_STATUS_CODES,
  DELIVERED_STATUS_CODES,
} from "@/features/service-orders/dashboard-config";
import {
  SP_TIMEZONE,
  formatAge,
} from "@/features/service-orders/dashboard-utils";
import { BarChart, type BarChartItem } from "@/features/service-orders/reports/bar-chart";
import {
  buildAssistanceReportQueryString,
  parseAssistanceReportFilters,
} from "@/features/service-orders/reports/filters";
import { KpiCard } from "@/features/service-orders/reports/kpi-card";
import {
  computeOnTime,
  type OnTimeInputRow,
  type OnTimeLateOrder,
  type OnTimeTechRow,
} from "@/features/service-orders/reports/on-time";
import {
  ReportTable,
  type ReportTableColumn,
} from "@/features/service-orders/reports/report-table";

export const metadata = { title: "Pontualidade · Relatórios da Assistência" };

type RawLifecycleRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  assigned_technician_id: string | null;
  delivered_at: string | null;
  estimated_delivery_at: string | null;
  customers: { name: string } | null;
  profiles: { name: string } | null;
};

type RawOpenLateRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  estimated_delivery_at: string | null;
  status_name: string | null;
  customers: { name: string } | null;
  profiles: { name: string } | null;
};

const decimalFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatDateTimeSP(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export default async function OnTimeReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [rawParams, supabase, { current }] = await Promise.all([
    searchParams,
    createClient(),
    getBusinessUnitContext(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return null;
  }

  const filters = parseAssistanceReportFilters(rawParams);
  const now = new Date();
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;

  let deliveredQuery = supabase
    .from("service_order_lifecycle")
    .select(
      "id,number,equipment_name,assigned_technician_id,delivered_at,estimated_delivery_at,customers(name),profiles(name)",
    )
    .eq("business_unit_id", current.id)
    .in("status_code", [...DELIVERED_STATUS_CODES])
    .gte("delivered_at", filters.fromIso)
    .lte("delivered_at", filters.toIso)
    .order("delivered_at", { ascending: true })
    .limit(2000);

  let openLateQuery = supabase
    .from("service_order_lifecycle")
    .select(
      "id,number,equipment_name,estimated_delivery_at,status_name,customers(name),profiles(name)",
    )
    .eq("business_unit_id", current.id)
    .not("status_code", "in", closedInFilter)
    .not("estimated_delivery_at", "is", null)
    .lt("estimated_delivery_at", now.toISOString())
    .order("estimated_delivery_at", { ascending: true })
    .limit(50);

  if (filters.tecnico) {
    if (filters.tecnico === "none") {
      deliveredQuery = deliveredQuery.is("assigned_technician_id", null);
      openLateQuery = openLateQuery.is("assigned_technician_id", null);
    } else {
      deliveredQuery = deliveredQuery.eq("assigned_technician_id", filters.tecnico);
      openLateQuery = openLateQuery.eq("assigned_technician_id", filters.tecnico);
    }
  }

  const [deliveredRes, openLateRes] = await Promise.all([
    deliveredQuery,
    openLateQuery,
  ]);

  const mappedDelivered: OnTimeInputRow[] = (
    (deliveredRes.data ?? []) as unknown as RawLifecycleRow[]
  )
    .filter((row) => Boolean(row.id && row.number))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      equipment_name: row.equipment_name,
      customer_name: row.customers?.name ?? null,
      assigned_technician_id: row.assigned_technician_id,
      technician_name: row.profiles?.name ?? null,
      delivered_at: row.delivered_at,
      estimated_delivery_at: row.estimated_delivery_at,
    }));

  const report = computeOnTime(mappedDelivered, {
    start: filters.start,
    end: filters.end,
  });

  const openLateRows = (
    (openLateRes.data ?? []) as unknown as RawOpenLateRow[]
  ).filter((row) => Boolean(row.id && row.number && row.estimated_delivery_at));

  const queryString = buildAssistanceReportQueryString(filters);

  const chartItems: BarChartItem[] = report.weekly.map((week) => ({
    key: week.key,
    label: week.label,
    segments: [
      { key: "onTime", label: "No prazo", value: week.onTime, tone: "emerald" },
      { key: "late", label: "Atrasadas", value: week.late, tone: "red" },
    ],
  }));

  const techColumns: ReportTableColumn<OnTimeTechRow>[] = [
    {
      key: "name",
      header: "Técnico",
      render: (row) => (
        <span className="text-foreground font-semibold">{row.name}</span>
      ),
    },
    {
      key: "delivered",
      header: "Entregues",
      align: "right",
      render: (row) => row.deliveredCount,
    },
    {
      key: "onTimePct",
      header: "% no prazo",
      align: "right",
      render: (row) =>
        row.onTimePct !== null ? (
          <span
            className={`font-semibold ${
              row.onTimePct >= 80
                ? "text-emerald-300"
                : row.onTimePct >= 60
                  ? "text-amber-300"
                  : "text-red-300"
            }`}
          >
            {Math.round(row.onTimePct)}%
          </span>
        ) : (
          <span className="text-muted">—</span>
        ),
    },
    {
      key: "avgLate",
      header: "Atraso médio",
      align: "right",
      render: (row) =>
        row.avgLateDays !== null
          ? `${decimalFormatter.format(row.avgLateDays)}d`
          : "—",
    },
  ];

  const lateColumns: ReportTableColumn<OnTimeLateOrder>[] = [
    {
      key: "number",
      header: "O.S.",
      render: (row) => (
        <Link
          href={`/ordens-de-servico/${row.id}`}
          className="text-foreground hover:text-primary inline-flex items-center gap-1 font-bold"
        >
          {row.number}
          <ExternalLink className="h-3 w-3 opacity-60" />
        </Link>
      ),
    },
    {
      key: "customer",
      header: "Cliente / Aparelho",
      render: (row) => (
        <div>
          <p className="text-foreground font-medium">{row.customerName}</p>
          <p className="text-muted text-xs">{row.equipmentName}</p>
        </div>
      ),
    },
    {
      key: "technician",
      header: "Técnico",
      render: (row) => <span className="text-muted">{row.technicianName}</span>,
    },
    {
      key: "due",
      header: "Prazo",
      render: (row) => (
        <span className="text-muted tabular-nums">
          {formatDateTimeSP(row.estimatedDeliveryAt)}
        </span>
      ),
    },
    {
      key: "delivered",
      header: "Entregue em",
      render: (row) => (
        <span className="text-muted tabular-nums">
          {formatDateTimeSP(row.deliveredAt)}
        </span>
      ),
    },
    {
      key: "lateDays",
      header: "Atraso",
      align: "right",
      render: (row) => (
        <span className="font-bold text-red-400 tabular-nums">
          {decimalFormatter.format(row.lateDays)}d
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted text-xs">
          Considera O.S. entregues (faturadas ou fechadas) entre {filters.from} e {filters.to}.
        </p>
        <Link
          href={`/api/relatorios/assistencia/pontualidade.csv?${queryString}`}
          className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </Link>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="% no prazo"
          value={report.onTimePct !== null ? `${Math.round(report.onTimePct)}%` : "—"}
          helper={
            report.withDeadlineCount > 0
              ? `${report.onTimeCount} de ${report.withDeadlineCount} com prazo`
              : "Sem entregas com prazo informado"
          }
          tone={
            report.onTimePct === null
              ? "default"
              : report.onTimePct >= 80
                ? "emerald"
                : report.onTimePct >= 60
                  ? "amber"
                  : "red"
          }
          icon={CheckCircle2}
        />

        <KpiCard
          label="Atraso médio"
          value={
            report.avgLateDays !== null
              ? `${decimalFormatter.format(report.avgLateDays)}d`
              : "—"
          }
          helper={
            report.lateCount > 0
              ? `Média sobre ${report.lateCount} entregue(s) com atraso`
              : "Nenhuma entrega atrasada no período"
          }
          tone={report.lateCount > 0 ? "red" : "emerald"}
          icon={Clock}
        />

        <KpiCard
          label="Entregues no período"
          value={String(report.deliveredCount)}
          helper={`${report.withDeadlineCount} com prazo definido`}
          tone="cyan"
          icon={PackageCheck}
        />

        <KpiCard
          label="Sem prazo informado"
          value={String(report.withoutDeadlineCount)}
          helper="Entregues sem previsão na abertura"
          tone={report.withoutDeadlineCount > 0 ? "amber" : "default"}
          icon={CalendarX2}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <BarChart
            title="Pontualidade por semana ISO"
            subtitle="Comparativo entre entregas no prazo e com atraso"
            items={chartItems}
            emptyTitle="Sem entregas com prazo nesta janela"
            emptyDescription="Não há entregas com prazo informado no período selecionado."
          />
        </div>

        <section className="bg-card border-border flex flex-col overflow-hidden rounded-2xl border shadow-sm">
          <div className="border-border flex items-center justify-between gap-2 border-b px-4 py-3.5">
            <div className="flex items-center gap-2">
              <span className="border-red-500/30 bg-red-500/10 text-red-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-foreground text-sm font-bold">Abertas já atrasadas hoje</h2>
                <p className="text-muted text-xs">{openLateRows.length} pendente(s) com prazo vencido</p>
              </div>
            </div>
            <Link
              href="/ordens-de-servico?view=list&filtro=late"
              className="text-primary text-xs font-semibold hover:underline"
            >
              Ver fila
            </Link>
          </div>

          {openLateRows.length === 0 ? (
            <EmptyState
              title="Nenhuma O.S. aberta atrasada"
              description="Todas as ordens abertas estão dentro do prazo."
            />
          ) : (
            <div className="divide-border divide-y">
              {openLateRows.slice(0, 8).map((row) => (
                <Link
                  key={row.id}
                  href={`/ordens-de-servico/${row.id}`}
                  className="hover:bg-surface-elevated/60 flex items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-foreground truncate font-semibold">
                      {row.number} · {row.customers?.name ?? "Cliente"}
                    </p>
                    <p className="text-muted truncate">
                      {row.equipment_name ?? "Equipamento"} · {row.status_name ?? ""}
                    </p>
                  </div>
                  <span className="shrink-0 font-bold text-red-400 tabular-nums">
                    -{formatAge(row.estimated_delivery_at, now)}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </section>
      </div>

      <ReportTable
        title="Pontualidade por técnico"
        subtitle="Volume entregue e cumprimento do prazo por responsável"
        columns={techColumns}
        rows={report.byTechnician}
        getRowKey={(row) => row.technicianId ?? "none"}
      />

      <ReportTable
        title="10 maiores atrasos do período"
        subtitle="Ordens entregues após o prazo previsto"
        columns={lateColumns}
        rows={report.topLateOrders}
        getRowKey={(row) => row.id}
        emptyTitle="Nenhum atraso registrado"
        emptyDescription="Todas as entregas com prazo neste período ocorreram dentro do previsto."
      />
    </div>
  );
}

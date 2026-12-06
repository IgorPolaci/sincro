import Link from "next/link";
import {
  Clock,
  Download,
  ExternalLink,
  Info,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { DELIVERED_STATUS_CODES } from "@/features/service-orders/dashboard-config";
import {
  SP_TIMEZONE,
  getTodayDateStringSP,
} from "@/features/service-orders/dashboard-utils";
import { BarChart, type BarChartItem } from "@/features/service-orders/reports/bar-chart";
import {
  buildAssistanceReportQueryString,
  parseAssistanceReportFilters,
} from "@/features/service-orders/reports/filters";
import { KpiCard } from "@/features/service-orders/reports/kpi-card";
import {
  ReportTable,
  type ReportTableColumn,
} from "@/features/service-orders/reports/report-table";
import {
  computeWarrantyRate,
  type WarrantyChildOrder,
  type WarrantyOriginalOrder,
  type WarrantyPairItem,
  type WarrantyServiceLink,
  type WarrantyServiceRow,
  type WarrantyTechRow,
} from "@/features/service-orders/reports/warranty";

export const metadata = { title: "Retorno em garantia · Relatórios da Assistência" };

type RawOriginalRow = {
  id: string | null;
  number: string | null;
  assigned_technician_id: string | null;
  delivered_at: string | null;
  profiles: { name: string } | null;
};

type RawChildRow = {
  id: string | null;
  number: string | null;
  warranty_reference_id: string | null;
  is_warranty: boolean | null;
  reported_defect: string | null;
  created_at: string | null;
  status_code: string | null;
  status_name: string | null;
  customers: { name: string } | null;
  equipment_name: string | null;
};

const decimalFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatDateSP(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    dateStyle: "short",
  }).format(date);
}

export default async function WarrantyReportPage({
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
  const todaySP = getTodayDateStringSP();

  let originalsQuery = supabase
    .from("service_order_lifecycle")
    .select("id,number,assigned_technician_id,delivered_at,profiles(name)")
    .eq("business_unit_id", current.id)
    .in("status_code", [...DELIVERED_STATUS_CODES])
    .gte("delivered_at", filters.fromIso)
    .lte("delivered_at", filters.toIso)
    .limit(2000);

  if (filters.tecnico) {
    originalsQuery =
      filters.tecnico === "none"
        ? originalsQuery.is("assigned_technician_id", null)
        : originalsQuery.eq("assigned_technician_id", filters.tecnico);
  }

  const [originalsRes, childrenRes, activeWarrantiesRes] = await Promise.all([
    originalsQuery,
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,warranty_reference_id,is_warranty,reported_defect,created_at,status_code,status_name,equipment_name,customers(name)",
      )
      .eq("business_unit_id", current.id)
      .eq("is_warranty", true)
      .order("created_at", { ascending: false })
      .limit(1000),
    supabase
      .from("service_orders")
      .select("id", { count: "exact", head: true })
      .eq("business_unit_id", current.id)
      .gte("warranty_until", todaySP),
  ]);

  const originals: WarrantyOriginalOrder[] = (
    (originalsRes.data ?? []) as unknown as RawOriginalRow[]
  )
    .filter((row) => Boolean(row.id && row.number))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      assigned_technician_id: row.assigned_technician_id,
      technician_name: row.profiles?.name ?? null,
      delivered_at: row.delivered_at,
    }));

  const originalIds = originals.map((o) => o.id);
  let services: WarrantyServiceLink[] = [];

  if (originalIds.length > 0) {
    const { data: svcData } = await supabase
      .from("service_order_services")
      .select("service_order_id,description")
      .eq("business_unit_id", current.id)
      .is("removed_at", null)
      .in("service_order_id", originalIds.slice(0, 500));

    services = (svcData ?? []) as WarrantyServiceLink[];
  }

  const warrantyChildren: WarrantyChildOrder[] = (
    (childrenRes.data ?? []) as unknown as RawChildRow[]
  )
    .filter((row) => Boolean(row.id && row.number && row.created_at))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      warranty_reference_id: row.warranty_reference_id,
      is_warranty: Boolean(row.is_warranty),
      reported_defect: row.reported_defect,
      created_at: row.created_at!,
      status_code: row.status_code,
      status_name: row.status_name,
      customer_name: row.customers?.name ?? null,
      equipment_name: row.equipment_name,
    }));

  const report = computeWarrantyRate({
    deliveredOriginals: originals,
    warrantyChildren,
    services,
  });

  const childrenOpenedInPeriod = warrantyChildren.filter(
    (c) =>
      c.created_at >= filters.fromIso && c.created_at <= filters.toIso,
  ).length;

  const queryString = buildAssistanceReportQueryString(filters);

  const reasonChartItems: BarChartItem[] = report.byReason.slice(0, 10).map((r) => ({
    key: r.id,
    label: r.label,
    segments: [{ key: "count", label: "Retornos", value: r.count, tone: "red" }],
  }));

  const techChartItems: BarChartItem[] = report.byOriginalTechnician
    .filter((t) => t.returned > 0)
    .slice(0, 10)
    .map((t) => ({
      key: t.technicianId ?? "none",
      label: t.name,
      segments: [{ key: "returned", label: "Retornos", value: t.returned, tone: "amber" }],
    }));

  const techColumns: ReportTableColumn<WarrantyTechRow>[] = [
    {
      key: "name",
      header: "Técnico da O.S. original",
      render: (row) => <span className="text-foreground font-semibold">{row.name}</span>,
    },
    {
      key: "delivered",
      header: "Entregues",
      align: "right",
      render: (row) => row.delivered,
    },
    {
      key: "returned",
      header: "Retornos",
      align: "right",
      render: (row) => (
        <span className={row.returned > 0 ? "font-bold text-red-400" : "text-muted"}>
          {row.returned}
        </span>
      ),
    },
    {
      key: "rate",
      header: "Taxa de retorno",
      align: "right",
      render: (row) =>
        row.returnRatePct !== null
          ? `${decimalFormatter.format(row.returnRatePct)}%`
          : "—",
    },
  ];

  const serviceColumns: ReportTableColumn<WarrantyServiceRow>[] = [
    {
      key: "desc",
      header: "Serviço executado na O.S. original",
      render: (row) => <span className="text-foreground font-medium">{row.description}</span>,
    },
    {
      key: "exec",
      header: "Executados",
      align: "right",
      render: (row) => row.executed,
    },
    {
      key: "ret",
      header: "Retornos",
      align: "right",
      render: (row) => (
        <span className={row.returned > 0 ? "font-bold text-red-400" : "text-muted"}>
          {row.returned}
        </span>
      ),
    },
    {
      key: "rate",
      header: "Taxa",
      align: "right",
      render: (row) =>
        row.returnRatePct !== null
          ? `${decimalFormatter.format(row.returnRatePct)}%`
          : "—",
    },
  ];

  const pairColumns: ReportTableColumn<WarrantyPairItem>[] = [
    {
      key: "child",
      header: "O.S. Garantia",
      render: (row) => (
        <Link
          href={`/ordens-de-servico/${row.childId}`}
          className="text-foreground hover:text-primary inline-flex items-center gap-1 font-bold"
        >
          {row.childNumber}
          <ExternalLink className="h-3 w-3 opacity-60" />
        </Link>
      ),
    },
    {
      key: "original",
      header: "O.S. Original",
      render: (row) =>
        row.originalId && row.originalNumber ? (
          <Link
            href={`/ordens-de-servico/${row.originalId}`}
            className="text-primary hover:underline inline-flex items-center gap-1 font-semibold"
          >
            {row.originalNumber}
            <ExternalLink className="h-3 w-3 opacity-60" />
          </Link>
        ) : (
          <span className="text-muted">—</span>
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
      key: "tech",
      header: "Técnico original",
      render: (row) => <span className="text-muted">{row.originalTechnicianName}</span>,
    },
    {
      key: "reason",
      header: "Motivo",
      render: (row) => <span className="text-amber-300 font-medium">{row.reasonLabel}</span>,
    },
    {
      key: "date",
      header: "Abertura / Dias",
      align: "right",
      render: (row) => (
        <span className="text-muted tabular-nums">
          {formatDateSP(row.createdAt)}
          {row.daysToReturn !== null ? ` (${Math.round(row.daysToReturn)}d)` : ""}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="border-cyan-500/30 bg-cyan-500/10 text-cyan-200 inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs">
          <Info className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span>A garantia dura até 90 dias; períodos recentes ainda amadurecem.</span>
        </div>

        <Link
          href={`/api/relatorios/assistencia/garantia.csv?${queryString}`}
          className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </Link>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Taxa de retorno (coorte)"
          value={
            report.returnRatePct !== null
              ? `${decimalFormatter.format(report.returnRatePct)}%`
              : "—"
          }
          helper={
            report.deliveredOriginalsCount > 0
              ? `${report.cohortReturnedCount} de ${report.deliveredOriginalsCount} entregues retornaram`
              : "Nenhuma entrega na coorte"
          }
          tone={
            report.returnRatePct === null
              ? "default"
              : report.returnRatePct <= 5
                ? "emerald"
                : report.returnRatePct <= 10
                  ? "amber"
                  : "red"
          }
          icon={ShieldAlert}
        />

        <KpiCard
          label="Retornos no período"
          value={String(childrenOpenedInPeriod)}
          helper={`${report.cohortReturnedCount} vinculados à coorte selecionada`}
          tone={childrenOpenedInPeriod > 0 ? "amber" : "emerald"}
          icon={RotateCcw}
        />

        <KpiCard
          label="Garantias vigentes"
          value={String(activeWarrantiesRes.count ?? 0)}
          helper={`O.S. com garantia válida até >= ${todaySP}`}
          tone="cyan"
          icon={ShieldCheck}
        />

        <KpiCard
          label="Tempo médio entrega → retorno"
          value={
            report.avgDaysToReturn !== null
              ? `${decimalFormatter.format(report.avgDaysToReturn)}d`
              : "—"
          }
          helper="Média entre entrega original e abertura em garantia"
          tone="default"
          icon={Clock}
        />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <BarChart
          title="Motivos de retorno (defeito relatado)"
          subtitle="Classificação automática pelas palavras-chave de defeito"
          items={reasonChartItems}
          emptyTitle="Sem retornos em garantia na coorte"
        />

        <BarChart
          title="Retornos por técnico da O.S. original"
          subtitle="Atribuído sempre ao técnico que executou o reparo original"
          items={techChartItems}
          emptyTitle="Sem retornos atribuídos"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportTable
          title="Por técnico da O.S. original"
          columns={techColumns}
          rows={report.byOriginalTechnician}
          getRowKey={(row) => row.technicianId ?? "none"}
        />

        <ReportTable
          title="Por serviço executado na O.S. original"
          columns={serviceColumns}
          rows={report.byService.slice(0, 15)}
          getRowKey={(row) => row.description}
        />
      </div>

      <ReportTable
        title="O.S. de garantia vinculadas à coorte"
        subtitle="Clique para abrir a O.S. de garantia ou a O.S. original"
        columns={pairColumns}
        rows={report.pairs.slice(0, 20)}
        getRowKey={(row) => row.childId}
        emptyTitle="Nenhum retorno em garantia registrado para esta coorte"
      />
    </div>
  );
}

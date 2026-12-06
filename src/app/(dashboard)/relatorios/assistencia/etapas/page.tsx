import Link from "next/link";
import {
  AlertTriangle,
  Clock,
  Download,
  ExternalLink,
  Hourglass,
  Layers,
} from "lucide-react";
import { z } from "zod";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import {
  DELIVERED_STATUS_CODES,
  FUNNEL_GROUP_IDS,
  getFunnelGroupById,
  type FunnelGroupId,
} from "@/features/service-orders/dashboard-config";
import {
  formatDurationDH,
  hoursBetween,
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
  getSlowestInStage,
  summarizeStages,
  type StageDurationRow,
  type StageSummaryRow,
} from "@/features/service-orders/reports/stages";

export const metadata = { title: "Tempo por etapa · Relatórios da Assistência" };

type DrillDownRow = {
  key: string;
  serviceOrderId: string;
  number: string;
  customerName: string;
  equipmentName: string;
  hours: number;
  isOpen: boolean;
};

export default async function StageDurationsReportPage({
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
  const selectedGroupId: FunnelGroupId | undefined = z
    .enum(FUNNEL_GROUP_IDS)
    .optional()
    .catch(undefined)
    .parse(rawParams.etapa?.trim() || undefined);

  let deliveredQuery = supabase
    .from("service_order_lifecycle")
    .select("created_at,delivered_at")
    .eq("business_unit_id", current.id)
    .in("status_code", [...DELIVERED_STATUS_CODES])
    .gte("delivered_at", filters.fromIso)
    .lte("delivered_at", filters.toIso)
    .limit(2000);

  if (filters.tecnico) {
    deliveredQuery =
      filters.tecnico === "none"
        ? deliveredQuery.is("assigned_technician_id", null)
        : deliveredQuery.eq("assigned_technician_id", filters.tecnico);
  }

  const [rpcRes, deliveredRes] = await Promise.all([
    supabase.rpc("service_order_stage_durations", {
      p_business_unit_id: current.id,
      p_from: filters.fromIso,
      p_to: filters.toIso,
    }),
    deliveredQuery,
  ]);

  const rawStages = ((rpcRes.error ? [] : rpcRes.data) ?? []) as StageDurationRow[];
  const filteredStages = filters.tecnico
    ? rawStages.filter((row) =>
        filters.tecnico === "none"
          ? row.assigned_technician_id === null
          : row.assigned_technician_id === filters.tecnico,
      )
    : rawStages;

  const summary = summarizeStages(filteredStages);
  const bottleneckStage = summary.stages.find((s) => s.isBottleneck) ?? null;

  const deliveredRows = (deliveredRes.data ?? []) as Array<{
    created_at: string | null;
    delivered_at: string | null;
  }>;
  let totalHoursSum = 0;
  let totalHoursCount = 0;
  for (const row of deliveredRows) {
    if (row.created_at && row.delivered_at) {
      totalHoursSum += Math.max(0, hoursBetween(row.created_at, row.delivered_at));
      totalHoursCount += 1;
    }
  }
  const avgEntryToDeliveryHours =
    totalHoursCount > 0 ? totalHoursSum / totalHoursCount : null;

  const queryString = buildAssistanceReportQueryString(filters);

  const chartItems: BarChartItem[] = summary.stages.map((stage) => ({
    key: stage.id,
    label: stage.isBottleneck ? `${stage.label} (Gargalo)` : stage.label,
    segments: [
      {
        key: "avgHours",
        label: "Média (h)",
        value: Number(stage.avgHours.toFixed(1)),
        tone: stage.isBottleneck ? "primary" : "cyan",
      },
    ],
  }));

  const selectedGroupMeta = getFunnelGroupById(selectedGroupId);
  let drillDownRows: DrillDownRow[] = [];

  if (selectedGroupId && selectedGroupMeta) {
    const slowest = getSlowestInStage(filteredStages, selectedGroupId, 10);
    const ids = Array.from(new Set(slowest.map((item) => item.serviceOrderId)));
    const orderInfoMap = new Map<
      string,
      { number: string; customerName: string; equipmentName: string }
    >();

    if (ids.length > 0) {
      const { data: orderDetails } = await supabase
        .from("service_orders")
        .select("id,number,equipment_name,customers(name)")
        .eq("business_unit_id", current.id)
        .in("id", ids);

      for (const ord of (orderDetails ?? []) as unknown as Array<{
        id: string;
        number: string;
        equipment_name: string;
        customers: { name: string } | null;
      }>) {
        orderInfoMap.set(ord.id, {
          number: ord.number,
          customerName: ord.customers?.name ?? "Cliente não identificado",
          equipmentName: ord.equipment_name,
        });
      }
    }

    drillDownRows = slowest.map((item, idx) => {
      const info = orderInfoMap.get(item.serviceOrderId);
      return {
        key: `${item.serviceOrderId}-${item.enteredAt}-${idx}`,
        serviceOrderId: item.serviceOrderId,
        number: info?.number ?? "O.S.",
        customerName: info?.customerName ?? "Cliente não identificado",
        equipmentName: info?.equipmentName ?? "Equipamento",
        hours: item.hours,
        isOpen: item.leftAt === null,
      };
    });
  }

  const stageColumns: ReportTableColumn<StageSummaryRow>[] = [
    {
      key: "stage",
      header: "Etapa",
      render: (row) => (
        <Link
          href={`/relatorios/assistencia/etapas?${queryString}&etapa=${row.id}`}
          className="text-foreground hover:text-primary inline-flex items-center gap-2 font-semibold"
        >
          <span>{row.label}</span>
          {row.isBottleneck && (
            <span className="border-primary/40 bg-primary/15 text-primary rounded-full border px-2 py-0.5 text-[10px] font-bold">
              Gargalo
            </span>
          )}
        </Link>
      ),
    },
    {
      key: "passages",
      header: "Passagens",
      align: "right",
      render: (row) => (
        <span>
          {row.passages}
          {row.openPassages > 0 && (
            <span className="text-muted ml-1 text-xs">({row.openPassages} abertas)</span>
          )}
        </span>
      ),
    },
    {
      key: "avg",
      header: "Média",
      align: "right",
      render: (row) => (
        <span className="font-semibold">
          {row.passages > 0 ? formatDurationDH(row.avgHours) : "—"}
        </span>
      ),
    },
    {
      key: "median",
      header: "Mediana",
      align: "right",
      render: (row) => (row.passages > 0 ? formatDurationDH(row.medianHours) : "—"),
    },
    {
      key: "p90",
      header: "P90",
      align: "right",
      render: (row) => (row.passages > 0 ? formatDurationDH(row.p90Hours) : "—"),
    },
  ];

  const drillColumns: ReportTableColumn<DrillDownRow>[] = [
    {
      key: "number",
      header: "O.S.",
      render: (row) => (
        <Link
          href={`/ordens-de-servico/${row.serviceOrderId}`}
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
      key: "status",
      header: "Situação",
      render: (row) =>
        row.isOpen ? (
          <span className="text-amber-300 font-semibold">Em aberto na etapa</span>
        ) : (
          <span className="text-muted">Concluída</span>
        ),
    },
    {
      key: "duration",
      header: "Tempo na etapa",
      align: "right",
      render: (row) => (
        <span className="text-foreground font-bold">{formatDurationDH(row.hours)}</span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted text-xs">
          Clique em uma etapa na tabela abaixo para listar as 10 O.S. mais lentas nela.
        </p>
        <Link
          href={`/api/relatorios/assistencia/etapas.csv?${queryString}`}
          className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </Link>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Tempo médio entrada → entregue"
          value={formatDurationDH(avgEntryToDeliveryHours)}
          helper={
            totalHoursCount > 0
              ? `Média de ${totalHoursCount} O.S. entregues`
              : "Sem entregas no período"
          }
          tone="cyan"
          icon={Clock}
        />

        <KpiCard
          label="Etapa gargalo"
          value={bottleneckStage ? bottleneckStage.label : "—"}
          helper={
            bottleneckStage
              ? `Média de ${formatDurationDH(bottleneckStage.avgHours)}`
              : "Sem passagens registradas"
          }
          tone={bottleneckStage ? "primary" : "default"}
          icon={AlertTriangle}
        />

        <KpiCard
          label="Passagens no período"
          value={String(summary.totalPassages)}
          helper={`${summary.totalOpenPassages} ainda em aberto`}
          tone="default"
          icon={Layers}
        />

        <KpiCard
          label="Soma das médias das etapas"
          value={summary.totalPassages > 0 ? formatDurationDH(summary.sumAvgHours) : "—"}
          helper="Tempo acumulado típico nas etapas"
          tone="amber"
          icon={Hourglass}
        />
      </section>

      <BarChart
        title="Tempo médio por etapa (horas)"
        subtitle="Etapa destacada em vermelho representa o maior gargalo médio"
        items={chartItems}
        emptyTitle="Sem movimentações de etapa no período"
        emptyDescription="Movimente ordens de serviço ou ajuste o filtro de datas."
      />

      <ReportTable
        title="Detalhamento por etapa do funil"
        subtitle="Média, mediana e percentil 90 (P90) das passagens iniciadas no período"
        columns={stageColumns}
        rows={summary.stages}
        getRowKey={(row) => row.id}
      />

      {selectedGroupMeta && (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-muted text-xs">
              Drill-down ativo: <strong className="text-foreground">{selectedGroupMeta.label}</strong>
            </p>
            <Link
              href={`/relatorios/assistencia/etapas?${queryString}`}
              className="text-primary text-xs font-semibold hover:underline"
            >
              Fechar drill-down
            </Link>
          </div>
          <ReportTable
            title={`Top 10 O.S. mais lentas em "${selectedGroupMeta.label}"`}
            columns={drillColumns}
            rows={drillDownRows}
            getRowKey={(row) => row.key}
            emptyTitle="Nenhuma passagem nesta etapa"
          />
        </div>
      )}
    </div>
  );
}

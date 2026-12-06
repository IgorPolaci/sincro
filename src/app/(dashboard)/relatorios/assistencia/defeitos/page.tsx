import Link from "next/link";
import {
  Cpu,
  Download,
  Package,
  Smartphone,
  Wrench,
} from "lucide-react";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { DEFECT_KEYWORDS } from "@/features/service-orders/dashboard-config";
import { daysBetween } from "@/features/service-orders/dashboard-utils";
import { BarChart, type BarChartItem } from "@/features/service-orders/reports/bar-chart";
import {
  buildDefectsReport,
  type DefectOrderInput,
  type ModelDefectCrossRow,
  type PartUsageRow,
  type UsedPartInput,
} from "@/features/service-orders/reports/defects";
import {
  buildAssistanceReportQueryString,
  parseAssistanceReportFilters,
} from "@/features/service-orders/reports/filters";
import { KpiCard } from "@/features/service-orders/reports/kpi-card";
import {
  ReportTable,
  type ReportTableColumn,
} from "@/features/service-orders/reports/report-table";

export const metadata = { title: "Defeitos e modelos · Relatórios da Assistência" };

type RawOrderRow = {
  id: string;
  reported_defect: string;
  brand_name: string | null;
  model_name: string | null;
  equipment_name: string;
  equipment_types: { name: string } | null;
  service_order_statuses: { code: string } | null;
};

const decimalFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export default async function DefectsAndModelsReportPage({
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

  let ordersQuery = supabase
    .from("service_orders")
    .select(
      "id,reported_defect,brand_name,model_name,equipment_name,equipment_types(name),service_order_statuses!inner(code)",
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

  const { data: ordersData } = await ordersQuery;
  const orders: DefectOrderInput[] = (
    (ordersData ?? []) as unknown as RawOrderRow[]
  ).map((row) => ({
    id: row.id,
    reported_defect: row.reported_defect,
    brand_name: row.brand_name,
    model_name: row.model_name,
    equipment_name: row.equipment_name,
    equipment_type_name: row.equipment_types?.name ?? null,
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

  const periodDays = Math.max(1, daysBetween(filters.start, filters.end));
  const periodWeeks = periodDays / 7;

  const report = buildDefectsReport({
    orders,
    parts,
    inventoryByProductId: inventoryMap,
    periodWeeks,
  });

  const queryString = buildAssistanceReportQueryString(filters);
  const lowCoverageCount = report.partsUsage.filter((p) => p.status === "repor").length;

  const defectChartItems: BarChartItem[] = report.topDefects.map((d) => ({
    key: d.key,
    label: `${d.label} (${Math.round(d.pct)}%)`,
    segments: [{ key: "count", label: "O.S.", value: d.count, tone: "primary" }],
  }));

  const modelChartItems: BarChartItem[] = report.topModels.map((m) => ({
    key: m.key,
    label: `${m.label} (${Math.round(m.pct)}%)`,
    segments: [{ key: "count", label: "O.S.", value: m.count, tone: "cyan" }],
  }));

  const equipChartItems: BarChartItem[] = report.topEquipmentTypes.map((e) => ({
    key: e.key,
    label: `${e.label} (${Math.round(e.pct)}%)`,
    segments: [{ key: "count", label: "O.S.", value: e.count, tone: "amber" }],
  }));

  const crossColumns: ReportTableColumn<ModelDefectCrossRow>[] = [
    {
      key: "model",
      header: "Modelo (Top 5)",
      render: (row) => (
        <span className="text-foreground font-semibold">
          {row.modelLabel}{" "}
          <span className="text-muted text-xs font-normal">({row.modelCount} O.S.)</span>
        </span>
      ),
    },
    {
      key: "defect",
      header: "Defeito mais comum",
      render: (row) => <span className="text-primary font-medium">{row.topDefectLabel}</span>,
    },
    {
      key: "share",
      header: "Ocorrências",
      align: "right",
      render: (row) => `${row.topDefectCount} (${Math.round(row.topDefectPct)}%)`,
    },
  ];

  const partColumns: ReportTableColumn<PartUsageRow>[] = [
    {
      key: "part",
      header: "Peça / SKU",
      render: (row) => (
        <div>
          <p className="text-foreground font-semibold">{row.productName}</p>
          <p className="text-muted text-xs">{row.sku}</p>
        </div>
      ),
    },
    {
      key: "used",
      header: "Qtd. usada",
      align: "right",
      render: (row) => decimalFormatter.format(row.quantityUsed),
    },
    {
      key: "weekly",
      header: "Média/sem.",
      align: "right",
      render: (row) => decimalFormatter.format(row.weeklyAvg),
    },
    {
      key: "stock",
      header: "Estoque atual",
      align: "right",
      render: (row) => decimalFormatter.format(row.currentStock),
    },
    {
      key: "coverage",
      header: "Cobertura",
      align: "right",
      render: (row) => {
        const label =
          row.coverageWeeks !== null
            ? `${decimalFormatter.format(row.coverageWeeks)} sem.`
            : "—";
        return (
          <div className="inline-flex items-center justify-end gap-2">
            <span className="tabular-nums">{label}</span>
            {row.status === "repor" && (
              <span className="rounded-full border border-red-500/35 bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-300">
                Repor
              </span>
            )}
            {row.status === "excesso" && (
              <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                Excesso
              </span>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted text-xs">
          Considera O.S. criadas entre {filters.from} e {filters.to} (exceto canceladas/estornadas).
        </p>
        <Link
          href={`/api/relatorios/assistencia/defeitos.csv?${queryString}`}
          className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </Link>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="O.S. analisadas"
          value={String(report.totalOrders)}
          helper="Entradas válidas no período"
          tone="cyan"
          icon={Wrench}
        />
        <KpiCard
          label="Principal defeito"
          value={report.topDefects[0]?.label ?? "—"}
          helper={
            report.topDefects[0]
              ? `${report.topDefects[0].count} O.S. (${Math.round(report.topDefects[0].pct)}%)`
              : "Sem ocorrências"
          }
          tone="primary"
          icon={Cpu}
        />
        <KpiCard
          label="Modelo mais frequente"
          value={report.topModels[0]?.label ?? "—"}
          helper={
            report.topModels[0]
              ? `${report.topModels[0].count} O.S. (${Math.round(report.topModels[0].pct)}%)`
              : "Sem modelos registrados"
          }
          tone="default"
          icon={Smartphone}
        />
        <KpiCard
          label="Peças para repor (<2 sem.)"
          value={String(lowCoverageCount)}
          helper={`${report.partsUsage.length} peça(s) utilizada(s) no período`}
          tone={lowCoverageCount > 0 ? "red" : "emerald"}
          icon={Package}
        />
      </section>

      {report.topDefects.length > 0 && (
        <div className="bg-card border-border flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-xs">
          <span className="text-muted font-semibold">Filtrar O.S. por defeito:</span>
          {report.topDefects.slice(0, 8).map((defect) => {
            const kw =
              DEFECT_KEYWORDS.find((c) => c.id === defect.key)?.keywords[0] ??
              defect.label;
            return (
              <Link
                key={defect.key}
                href={`/ordens-de-servico?view=list&q=${encodeURIComponent(kw)}`}
                className="border-border bg-surface-elevated text-foreground hover:border-primary/40 hover:text-primary inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-medium transition-colors"
              >
                {defect.label} ({defect.count})
              </Link>
            );
          })}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <BarChart
          title="Top 15 defeitos relatados"
          items={defectChartItems}
          emptyTitle="Sem defeitos registrados"
        />
        <BarChart
          title="Top 15 marcas e modelos"
          subtitle="Nomes normalizados sem diferenciação de acentos/espaços"
          items={modelChartItems}
          emptyTitle="Sem modelos registrados"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <BarChart
          title="Top 15 tipos de equipamento"
          items={equipChartItems}
          emptyTitle="Sem tipos registrados"
        />
        <ReportTable
          title="Cruzamento: Top 5 modelos × defeito mais comum"
          columns={crossColumns}
          rows={report.modelDefectCross}
          getRowKey={(row) => row.modelKey}
        />
      </div>

      <ReportTable
        title="Peças mais usadas e cobertura de estoque"
        subtitle="Cobertura = estoque atual da unidade / consumo médio semanal"
        columns={partColumns}
        rows={report.partsUsage}
        getRowKey={(row) => row.productId}
        emptyTitle="Nenhuma peça aplicada no período"
      />
    </div>
  );
}

import Link from "next/link";
import { redirect } from "next/navigation";
import {
  DollarSign,
  Download,
  ExternalLink,
  Info,
  Package,
  Percent,
  Receipt,
  TrendingUp,
} from "lucide-react";
import { getMyPermissions } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasPermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { BarChart, type BarChartItem } from "@/features/service-orders/reports/bar-chart";
import {
  buildAssistanceReportQueryString,
  parseAssistanceReportFilters,
} from "@/features/service-orders/reports/filters";
import { KpiCard } from "@/features/service-orders/reports/kpi-card";
import {
  computeProfit,
  type ProfitBreakdownRow,
  type ProfitInputRow,
  type ProfitOrderItem,
} from "@/features/service-orders/reports/profit";
import {
  ReportTable,
  type ReportTableColumn,
} from "@/features/service-orders/reports/report-table";

export const metadata = { title: "Lucro por O.S. · Relatórios da Assistência" };

const decimalFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export default async function ProfitReportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const [grantedPermissions, rawParams, supabase, { current }] = await Promise.all([
    getMyPermissions(),
    searchParams,
    createClient(),
    getBusinessUnitContext(),
  ]);

  const canViewRevenue = hasPermissionRequirement(grantedPermissions, [
    "finance.view",
    "report.view",
  ]);
  if (!canViewRevenue) {
    redirect("/dashboard?acesso=negado");
  }

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return null;
  }

  const filters = parseAssistanceReportFilters(rawParams);

  const { data, error } = await supabase.rpc("service_order_profit", {
    p_business_unit_id: current.id,
    p_from: filters.fromIso,
    p_to: filters.toIso,
  });

  const rawRows = ((error ? [] : data) ?? []) as ProfitInputRow[];
  const filteredRows = filters.tecnico
    ? rawRows.filter((row) =>
        filters.tecnico === "none"
          ? row.assigned_technician_id === null
          : row.assigned_technician_id === filters.tecnico,
      )
    : rawRows;

  const report = computeProfit(filteredRows);
  const queryString = buildAssistanceReportQueryString(filters);

  const weeklyChartItems: BarChartItem[] = report.weekly.map((w) => ({
    key: w.key,
    label: `${w.label} (${formatCurrency(w.grossProfit)})`,
    segments: [
      {
        key: "profit",
        label: "Lucro bruto (R$)",
        value: Math.max(0, Math.round(w.grossProfit)),
        tone: w.grossProfit >= 0 ? "emerald" : "red",
      },
    ],
  }));

  const breakdownColumns = (firstHeader: string): ReportTableColumn<ProfitBreakdownRow>[] => [
    {
      key: "label",
      header: firstHeader,
      render: (row) => <span className="text-foreground font-semibold">{row.label}</span>,
    },
    { key: "count", header: "O.S.", align: "right", render: (row) => row.orderCount },
    {
      key: "revenue",
      header: "Receita",
      align: "right",
      render: (row) => formatCurrency(row.revenue),
    },
    {
      key: "cost",
      header: "Custo peças",
      align: "right",
      render: (row) => <span className="text-muted">{formatCurrency(row.partsCost)}</span>,
    },
    {
      key: "profit",
      header: "Lucro bruto",
      align: "right",
      render: (row) => (
        <span className={`font-bold ${row.grossProfit < 0 ? "text-red-400" : "text-emerald-300"}`}>
          {formatCurrency(row.grossProfit)}
        </span>
      ),
    },
    {
      key: "margin",
      header: "Margem",
      align: "right",
      render: (row) =>
        row.marginPct !== null ? `${decimalFormatter.format(row.marginPct)}%` : "—",
    },
  ];

  const orderColumns: ReportTableColumn<ProfitOrderItem>[] = [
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
      key: "revenue",
      header: "Receita",
      align: "right",
      render: (row) => formatCurrency(row.revenue),
    },
    {
      key: "cost",
      header: "Peças",
      align: "right",
      render: (row) => <span className="text-muted">{formatCurrency(row.partsCost)}</span>,
    },
    {
      key: "profit",
      header: "Lucro",
      align: "right",
      render: (row) => (
        <span className={`font-bold ${row.grossProfit < 0 ? "text-red-400" : "text-emerald-300"}`}>
          {formatCurrency(row.grossProfit)}
        </span>
      ),
    },
    {
      key: "margin",
      header: "Margem",
      align: "right",
      render: (row) =>
        row.marginPct !== null ? `${decimalFormatter.format(row.marginPct)}%` : "—",
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="border-amber-500/30 bg-amber-500/10 text-amber-200 inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs">
          <Info className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>Mão de obra não tem custo cadastrado; margem é sobre peças.</span>
        </div>

        <Link
          href={`/api/relatorios/assistencia/lucro.csv?${queryString}`}
          className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <Download className="h-3.5 w-3.5" />
          Exportar CSV
        </Link>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard
          label="Receita entregue"
          value={formatCurrency(report.totalRevenue)}
          helper={`${report.orderCount} O.S. entregues`}
          tone="cyan"
          icon={DollarSign}
        />
        <KpiCard
          label="Custo de peças"
          value={formatCurrency(report.totalPartsCost)}
          helper="Snapshot de custo das peças aplicadas"
          tone="default"
          icon={Package}
        />
        <KpiCard
          label="Lucro bruto"
          value={formatCurrency(report.totalGrossProfit)}
          helper="Receita menos custo de peças"
          tone={report.totalGrossProfit < 0 ? "red" : "emerald"}
          icon={TrendingUp}
        />
        <KpiCard
          label="Margem média"
          value={
            report.avgMarginPct !== null
              ? `${decimalFormatter.format(report.avgMarginPct)}%`
              : "—"
          }
          helper="Sobre receita entregue"
          tone="primary"
          icon={Percent}
        />
        <KpiCard
          label="Ticket médio"
          value={report.avgTicket !== null ? formatCurrency(report.avgTicket) : "—"}
          helper="Por O.S. entregue"
          tone="default"
          icon={Receipt}
        />
      </section>

      <BarChart
        title="Lucro bruto por semana ISO"
        subtitle="Soma de receita menos custo de peças por semana de entrega"
        items={weeklyChartItems}
        emptyTitle="Sem entregas faturadas no período"
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportTable
          title="Lucro por técnico"
          columns={breakdownColumns("Técnico")}
          rows={report.byTechnician}
          getRowKey={(row) => row.key}
        />
        <ReportTable
          title="Lucro por tipo de equipamento"
          columns={breakdownColumns("Equipamento")}
          rows={report.byEquipmentType.slice(0, 15)}
          getRowKey={(row) => row.key}
        />
      </div>

      <ReportTable
        title="Lucro por serviço executado"
        columns={breakdownColumns("Serviço")}
        rows={report.byService.slice(0, 15)}
        getRowKey={(row) => row.key}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <ReportTable
          title="Top 10 O.S. mais lucrativas"
          columns={orderColumns}
          rows={report.topProfitable}
          getRowKey={(row) => row.serviceOrderId}
        />
        <ReportTable
          title="10 O.S. menos lucrativas"
          subtitle="Valores negativos indicam prejuízo sobre o custo das peças"
          columns={orderColumns}
          rows={report.leastProfitable}
          getRowKey={(row) => row.serviceOrderId}
        />
      </div>
    </div>
  );
}

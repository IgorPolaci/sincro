import Link from "next/link";
import { AlertTriangle, ChevronRight, Layers } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import type { FunnelTone } from "@/features/service-orders/dashboard-config";
import { fetchFunnel } from "@/features/service-orders/dashboard-queries";

type BenchFunnelProps = {
  businessUnitId: string;
  technicianId?: string;
};

const TONE_STYLES: Record<
  FunnelTone,
  {
    bar: string;
    card: string;
    count: string;
  }
> = {
  primary: {
    bar: "bg-primary",
    card: "border-primary/30 bg-primary/10 hover:bg-primary/15",
    count: "text-primary",
  },
  amber: {
    bar: "bg-amber-400",
    card: "border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/15",
    count: "text-amber-300",
  },
  cyan: {
    bar: "bg-cyan-400",
    card: "border-cyan-500/30 bg-cyan-500/10 hover:bg-cyan-500/15",
    count: "text-cyan-300",
  },
  emerald: {
    bar: "bg-emerald-400",
    card: "border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/15",
    count: "text-emerald-300",
  },
  red: {
    bar: "bg-red-400",
    card: "border-red-500/30 bg-red-500/10 hover:bg-red-500/15",
    count: "text-red-300",
  },
  muted: {
    bar: "bg-slate-400",
    card: "border-border bg-surface-elevated/60 hover:bg-surface-elevated",
    count: "text-foreground",
  },
};

const avgFormatter = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

function formatAvgDays(days: number): string {
  return `média ${avgFormatter.format(days)}d`;
}

export async function BenchFunnel({ businessUnitId, technicianId }: BenchFunnelProps) {
  const supabase = await createClient();
  const funnel = await fetchFunnel(supabase, businessUnitId, { technicianId });
  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";

  return (
    <section
      aria-label="Funil da bancada"
      className="bg-card border-border mb-5 overflow-hidden rounded-2xl border p-4 shadow-xl shadow-black/20 sm:p-5"
    >
      <header className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="border-border bg-surface-elevated text-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <Layers className="h-4 w-4" />
          </span>
          <div>
            <h2 className="text-foreground text-sm font-bold tracking-tight sm:text-base">
              Funil da bancada
            </h2>
            <p className="text-muted text-xs">
              {funnel.openCount} em aberto · {funnel.delivered30dCount} entregues nos últimos 30 dias
            </p>
          </div>
        </div>
        <span className="text-muted text-[11px] font-medium">
          Clique na etapa para filtrar o Kanban
        </span>
      </header>

      {/* Desktop: barra única segmentada proporcional */}
      <div className="hidden items-stretch gap-1 md:flex">
        {funnel.segments.map((segment, index) => {
          const style = TONE_STYLES[segment.tone];
          return (
            <div
              key={segment.id}
              style={{ width: `${segment.widthPercent}%` }}
              className="flex min-w-0 items-center gap-1"
            >
              <Link
                href={`/ordens-de-servico?view=kanban&grupo=${segment.id}${techQuery}`}
                title={`${segment.label}: ${segment.count} O.S. (${formatAvgDays(segment.avgDaysInStage)})`}
                className={`group relative flex h-full min-w-0 flex-1 flex-col justify-between rounded-xl border p-2.5 transition-colors ${
                  segment.isBottleneck
                    ? "border-primary bg-primary/15 ring-primary/40 ring-1"
                    : style.card
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className={`text-2xl font-black tracking-tight tabular-nums ${style.count}`}>
                    {segment.count}
                  </span>
                  {segment.isBottleneck && (
                    <span className="border-primary/40 bg-primary/20 text-primary inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold">
                      <span className="bg-primary h-1.5 w-1.5 animate-pulse rounded-full motion-reduce:animate-none" />
                      Gargalo
                    </span>
                  )}
                </div>

                <div className="mt-2 min-w-0">
                  <p className="text-foreground truncate text-xs font-semibold">{segment.label}</p>
                  <p className="text-muted truncate text-[11px] tabular-nums">
                    {formatAvgDays(segment.avgDaysInStage)}
                  </p>
                </div>

                <span
                  aria-hidden="true"
                  className={`mt-2 block h-1 w-full rounded-full opacity-80 ${
                    segment.isBottleneck ? "bg-primary animate-pulse motion-reduce:animate-none" : style.bar
                  }`}
                />
              </Link>

              {index < funnel.segments.length - 1 && (
                <ChevronRight
                  aria-hidden="true"
                  className="text-muted/60 h-3.5 w-3.5 shrink-0"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Mobile: lista vertical com mini-barra proporcional */}
      <div className="space-y-2 md:hidden">
        {funnel.segments.map((segment) => {
          const style = TONE_STYLES[segment.tone];
          const mobileBarWidth =
            funnel.totalCount > 0
              ? Math.max(8, Math.round((segment.count / funnel.totalCount) * 100))
              : 8;

          return (
            <Link
              key={segment.id}
              href={`/ordens-de-servico?view=kanban&grupo=${segment.id}${techQuery}`}
              className={`block rounded-xl border p-3 transition-colors ${
                segment.isBottleneck
                  ? "border-primary bg-primary/15 ring-primary/40 ring-1"
                  : style.card
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`text-lg font-black tabular-nums ${style.count}`}>
                    {segment.count}
                  </span>
                  <span className="text-foreground truncate text-xs font-semibold">
                    {segment.label}
                  </span>
                  {segment.isBottleneck && (
                    <span className="border-primary/40 bg-primary/20 text-primary inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold">
                      <AlertTriangle className="h-2.5 w-2.5" />
                      Gargalo
                    </span>
                  )}
                </div>
                <span className="text-muted shrink-0 text-[11px] tabular-nums">
                  {formatAvgDays(segment.avgDaysInStage)}
                </span>
              </div>
              <div className="bg-surface mt-2 h-1.5 w-full overflow-hidden rounded-full">
                <div
                  style={{ width: `${mobileBarWidth}%` }}
                  className={`h-full rounded-full ${segment.isBottleneck ? "bg-primary" : style.bar}`}
                />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}

export function BenchFunnelSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando funil da bancada"
      className="bg-card border-border mb-5 rounded-2xl border p-4 sm:p-5"
    >
      <div className="mb-3.5 flex items-center gap-2.5">
        <div className="bg-surface-elevated h-8 w-8 animate-pulse rounded-lg" />
        <div className="space-y-1.5">
          <div className="bg-surface-elevated h-4 w-36 animate-pulse rounded" />
          <div className="bg-surface-elevated h-3 w-52 animate-pulse rounded" />
        </div>
      </div>
      <div className="grid gap-2 md:grid-cols-7">
        {[1, 2, 3, 4, 5, 6, 7].map((i) => (
          <div key={i} className="bg-surface-elevated h-24 animate-pulse rounded-xl" />
        ))}
      </div>
    </section>
  );
}

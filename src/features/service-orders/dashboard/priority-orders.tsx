import Link from "next/link";
import { ArrowRight, ShieldAlert } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { createClient } from "@/lib/supabase/server";
import { getStatusColorStyle } from "@/features/service-orders/board-utils";
import { fetchPriorityOrders } from "@/features/service-orders/dashboard-queries";

type PriorityOrdersProps = {
  businessUnitId: string;
  technicianId?: string;
};

export async function PriorityOrders({ businessUnitId, technicianId }: PriorityOrdersProps) {
  const supabase = await createClient();
  const data = await fetchPriorityOrders(supabase, businessUnitId, { technicianId });
  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";

  return (
    <section
      aria-label="Prioridades: garantia e reabertas"
      className="bg-card border-border flex flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 space-y-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="border-primary/30 bg-primary/10 text-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
              <ShieldAlert className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-foreground truncate text-sm font-bold tracking-tight sm:text-base">
                Garantia e reabertas
              </h2>
              <p className="text-muted truncate text-xs font-medium">
                Retornos em garantia e ordens reabertas em atendimento prioritário
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
              data.totalCount > 0
                ? "border-primary/40 bg-primary/15 text-primary"
                : "border-border bg-surface text-muted"
            }`}
          >
            {data.totalCount}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <Link
            href={`/ordens-de-servico?view=list&filtro=warranty${techQuery}`}
            className="border-amber-500/35 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25 inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums transition-colors"
          >
            {data.warrantyCount} em garantia
          </Link>
          <span className="border-red-500/35 bg-red-500/15 text-red-300 inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums">
            {data.reopenedCount} {data.reopenedCount === 1 ? "reaberta" : "reabertas"}
          </span>
        </div>
      </header>

      {data.items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-4">
          <EmptyState
            title="Sem retornos em aberto"
            description="Nenhuma O.S. de garantia ou reaberta aguardando atendimento no momento."
          />
        </div>
      ) : (
        <div className="divide-border flex-1 divide-y">
          {data.items.map((item) => {
            const statusStyle = getStatusColorStyle(item.statusColor);
            const deviceLabel = [item.equipmentName, item.modelName].filter(Boolean).join(" · ");

            return (
              <div
                key={item.id}
                className="hover:bg-surface-elevated/50 flex items-center justify-between gap-3 px-4 py-3 transition-colors sm:px-5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/ordens-de-servico/${item.id}`}
                      className="text-foreground hover:text-primary text-sm font-bold tracking-tight"
                    >
                      {item.number}
                    </Link>
                    <span className="text-foreground truncate text-sm font-medium">
                      {item.customerName}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        item.kind === "reopened"
                          ? "border-red-500/35 bg-red-500/15 text-red-300"
                          : "border-amber-500/35 bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {item.kind === "reopened" ? "Reaberta" : "Garantia"}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`} />
                      {item.statusName}
                    </span>
                  </div>

                  <div className="text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    <span className="truncate">{deviceLabel}</span>
                    <span>{item.technicianName ?? "Sem técnico"}</span>
                  </div>
                </div>

                <span className="text-muted shrink-0 text-xs font-semibold tabular-nums">
                  há {item.daysInStage}d
                </span>
              </div>
            );
          })}
        </div>
      )}

      {data.totalCount > 0 && (
        <footer className="border-border bg-surface/60 flex items-center justify-end border-t px-4 py-2.5 sm:px-5">
          <Link
            href={`/ordens-de-servico?view=list&filtro=warranty${techQuery}`}
            className="text-primary hover:text-primary-dark inline-flex items-center gap-1 text-xs font-semibold transition-colors"
          >
            Ver garantias
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </footer>
      )}
    </section>
  );
}

export function PriorityOrdersSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando prioridades"
      className="bg-card border-border overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 space-y-2 border-b px-4 py-3.5 sm:px-5">
        <div className="bg-surface-elevated h-4 w-44 animate-pulse rounded" />
        <div className="flex gap-2">
          <div className="bg-surface-elevated h-5 w-24 animate-pulse rounded-full" />
          <div className="bg-surface-elevated h-5 w-20 animate-pulse rounded-full" />
        </div>
      </div>
      <div className="divide-border divide-y">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="space-y-1.5">
              <div className="bg-surface-elevated h-4 w-48 animate-pulse rounded" />
              <div className="bg-surface-elevated h-3 w-36 animate-pulse rounded" />
            </div>
            <div className="bg-surface-elevated h-5 w-14 animate-pulse rounded" />
          </div>
        ))}
      </div>
    </section>
  );
}

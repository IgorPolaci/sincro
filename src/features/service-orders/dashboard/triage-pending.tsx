import Link from "next/link";
import { ArrowRight, UserRoundX } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { createClient } from "@/lib/supabase/server";
import { fetchTriagePending } from "@/features/service-orders/dashboard-queries";
import { formatAge } from "@/features/service-orders/dashboard-utils";

type TriagePendingProps = {
  businessUnitId: string;
  technicianId?: string;
};

export async function TriagePending({ businessUnitId, technicianId }: TriagePendingProps) {
  const supabase = await createClient();
  const { summary, items } = await fetchTriagePending(supabase, businessUnitId, {
    technicianId,
  });
  const now = new Date();
  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";

  return (
    <section
      aria-label="Pendências de triagem"
      className="bg-card border-border flex flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 space-y-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="border-amber-500/30 bg-amber-500/10 text-amber-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <UserRoundX className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-foreground truncate text-sm font-bold tracking-tight sm:text-base">
              Pendências de triagem
            </h2>
            <p className="text-muted truncate text-xs font-medium">
              O.S. em aberto sem técnico atribuído ou sem prazo prometido
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <Link
            href="/ordens-de-servico?view=list&tecnico=none"
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums transition-colors ${
              summary.withoutTechnician > 0
                ? "border-amber-500/35 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                : "border-border bg-surface text-muted"
            }`}
          >
            {summary.withoutTechnician} sem técnico
          </Link>
          <Link
            href={`/ordens-de-servico?view=list&filtro=no_deadline${techQuery}`}
            className={`inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums transition-colors ${
              summary.withoutDeadline > 0
                ? "border-cyan-500/35 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
                : "border-border bg-surface text-muted"
            }`}
          >
            {summary.withoutDeadline} sem prazo
          </Link>
          {summary.missingBoth > 0 && (
            <span className="inline-flex items-center rounded-full border border-red-500/35 bg-red-500/15 px-2.5 py-0.5 text-red-300 tabular-nums">
              {summary.missingBoth} sem ambos
            </span>
          )}
        </div>
      </header>

      {items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-4">
          <EmptyState
            title="Triagem em dia"
            description="Todas as O.S. em aberto têm técnico responsável e prazo definido."
          />
        </div>
      ) : (
        <div className="divide-border flex-1 divide-y">
          {items.map((item) => {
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
                    <span className="border-border bg-surface-elevated text-muted rounded-full border px-2 py-0.5 text-[11px] font-medium">
                      {item.statusName}
                    </span>
                  </div>
                  <div className="text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    <span className="truncate">{deviceLabel}</span>
                    <span className="tabular-nums">aberta há {formatAge(item.createdAt, now)}</span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {item.missingTech && (
                    <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                      Sem técnico
                    </span>
                  )}
                  {item.missingDeadline && (
                    <span className="rounded-full border border-cyan-500/35 bg-cyan-500/15 px-2 py-0.5 text-[11px] font-semibold text-cyan-300">
                      Sem prazo
                    </span>
                  )}
                  <Link
                    href={`/ordens-de-servico/${item.id}`}
                    className="border-border bg-surface-elevated text-foreground hover:border-primary/50 hover:text-primary inline-flex h-7 items-center gap-1 rounded-lg border px-2 text-xs font-semibold transition-colors"
                  >
                    Abrir
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {(summary.withoutTechnician > items.length || summary.withoutDeadline > items.length) && (
        <footer className="border-border bg-surface/60 flex items-center justify-end gap-4 border-t px-4 py-2.5 sm:px-5">
          {summary.withoutTechnician > 0 && (
            <Link
              href="/ordens-de-servico?view=list&tecnico=none"
              className="text-primary hover:text-primary-dark inline-flex items-center gap-1 text-xs font-semibold transition-colors"
            >
              Ver sem técnico ({summary.withoutTechnician})
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          {summary.withoutDeadline > 0 && (
            <Link
              href={`/ordens-de-servico?view=list&filtro=no_deadline${techQuery}`}
              className="text-primary hover:text-primary-dark inline-flex items-center gap-1 text-xs font-semibold transition-colors"
            >
              Ver sem prazo ({summary.withoutDeadline})
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </footer>
      )}
    </section>
  );
}

export function TriagePendingSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando pendências de triagem"
      className="bg-card border-border overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 space-y-2 border-b px-4 py-3.5 sm:px-5">
        <div className="bg-surface-elevated h-4 w-44 animate-pulse rounded" />
        <div className="flex gap-2">
          <div className="bg-surface-elevated h-5 w-24 animate-pulse rounded-full" />
          <div className="bg-surface-elevated h-5 w-24 animate-pulse rounded-full" />
        </div>
      </div>
      <div className="divide-border divide-y">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="space-y-1.5">
              <div className="bg-surface-elevated h-4 w-48 animate-pulse rounded" />
              <div className="bg-surface-elevated h-3 w-36 animate-pulse rounded" />
            </div>
            <div className="bg-surface-elevated h-7 w-24 animate-pulse rounded-lg" />
          </div>
        ))}
      </div>
    </section>
  );
}

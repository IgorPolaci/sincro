import Link from "next/link";
import { Users } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { createClient } from "@/lib/supabase/server";
import { getInitials } from "@/features/service-orders/board-utils";
import { fetchTechLoad } from "@/features/service-orders/dashboard-queries";

type TechLoadProps = {
  businessUnitId: string;
};

export async function TechLoad({ businessUnitId }: TechLoadProps) {
  const supabase = await createClient();
  const data = await fetchTechLoad(supabase, businessUnitId);

  const totalLate = data.rows.reduce((sum, row) => sum + row.late, 0);
  const totalWaiting = data.rows.reduce((sum, row) => sum + row.waitingPartOrApproval, 0);
  const totalDeliveredMonth = data.rows.reduce((sum, row) => sum + row.deliveredMonth, 0);

  return (
    <section
      aria-label="Carga por técnico"
      className="bg-card border-border flex h-full flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="border-border bg-surface text-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <Users className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-foreground truncate text-sm font-bold tracking-tight">
              Carga por técnico
            </h2>
            <p className="text-muted text-[11px]">Distribuição da bancada</p>
          </div>
        </div>
        <span className="border-border bg-surface text-foreground shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums">
          {data.totalOpen} abertas
        </span>
      </header>

      <div className="border-border bg-surface/40 grid grid-cols-3 divide-x border-b text-center">
        <div className="px-2 py-2.5">
          <p
            className={`text-sm font-black tabular-nums ${
              totalLate > 0 ? "text-red-400" : "text-foreground"
            }`}
          >
            {totalLate}
          </p>
          <p className="text-muted text-[10px] font-medium uppercase">Atrasadas</p>
        </div>
        <div className="px-2 py-2.5">
          <p
            className={`text-sm font-black tabular-nums ${
              totalWaiting > 0 ? "text-amber-300" : "text-foreground"
            }`}
          >
            {totalWaiting}
          </p>
          <p className="text-muted text-[10px] font-medium uppercase">Aguardando</p>
        </div>
        <div className="px-2 py-2.5">
          <p
            className={`text-sm font-black tabular-nums ${
              totalDeliveredMonth > 0 ? "text-emerald-400" : "text-foreground"
            }`}
          >
            {totalDeliveredMonth}
          </p>
          <p className="text-muted text-[10px] font-medium uppercase">Entregues/mês</p>
        </div>
      </div>

      {data.rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-4">
          <EmptyState
            title="Sem carga registrada"
            description="Nenhuma O.S. aberta ou entregue neste mês."
          />
        </div>
      ) : (
        <div className="divide-border flex-1 divide-y overflow-y-auto lg:max-h-[300px]">
          {data.rows.map((row) => {
            const href = `/ordens-de-servico?view=list&tecnico=${row.technicianId ?? "none"}`;
            const barWidth =
              data.maxOpen > 0 ? Math.max(6, Math.round((row.open / data.maxOpen) * 100)) : 0;

            return (
              <Link
                key={row.technicianId ?? "none"}
                href={href}
                className="hover:bg-surface-elevated/60 block px-4 py-3 transition-colors"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="border-border bg-surface-elevated text-foreground inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold">
                      {row.technicianId ? getInitials(row.name) : "—"}
                    </span>
                    <span className="text-foreground truncate text-xs font-semibold">
                      {row.name}
                    </span>
                    {row.isOverloaded && (
                      <span className="rounded-full border border-amber-500/35 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                        Sobrecarregado
                      </span>
                    )}
                  </div>

                  <span className="text-foreground shrink-0 text-sm font-black tabular-nums">
                    {row.open}
                  </span>
                </div>

                <div className="bg-surface mt-2 h-1.5 w-full overflow-hidden rounded-full">
                  <div
                    style={{ width: `${row.open > 0 ? barWidth : 0}%` }}
                    className={`h-full rounded-full ${
                      row.isOverloaded ? "bg-amber-400" : "bg-primary"
                    }`}
                  />
                </div>

                <div className="text-muted mt-2 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] tabular-nums">
                  {row.late > 0 ? (
                    <span className="font-semibold text-red-400">
                      {row.late} atrasada{row.late === 1 ? "" : "s"}
                    </span>
                  ) : (
                    <span>0 atrasadas</span>
                  )}
                  <span>{row.waitingPartOrApproval} aguard. peça/aprov.</span>
                  <span>
                    {row.deliveredWeek} sem. · {row.deliveredMonth} mês
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <footer className="border-border bg-surface/60 flex items-center justify-between border-t px-4 py-2.5 text-xs">
        <span className="text-muted">Clique no técnico para filtrar</span>
        <Link
          href="/monitoramento"
          className="text-primary hover:text-primary-dark font-semibold transition-colors"
        >
          Ver monitoramento →
        </Link>
      </footer>
    </section>
  );
}

export function TechLoadSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando carga por técnico"
      className="bg-card border-border flex h-full flex-col overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 flex items-center justify-between gap-2 border-b px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="bg-surface-elevated h-8 w-8 animate-pulse rounded-lg" />
          <div className="space-y-1">
            <div className="bg-surface-elevated h-3.5 w-28 animate-pulse rounded" />
            <div className="bg-surface-elevated h-2.5 w-24 animate-pulse rounded" />
          </div>
        </div>
        <div className="bg-surface-elevated h-5 w-16 animate-pulse rounded-full" />
      </div>
      <div className="divide-border flex-1 divide-y">
        {[1, 2, 3].map((row) => (
          <div key={row} className="space-y-2 px-4 py-3">
            <div className="flex items-center justify-between">
              <div className="bg-surface-elevated h-4 w-32 animate-pulse rounded" />
              <div className="bg-surface-elevated h-4 w-6 animate-pulse rounded" />
            </div>
            <div className="bg-surface-elevated h-1.5 w-full animate-pulse rounded-full" />
          </div>
        ))}
      </div>
    </section>
  );
}

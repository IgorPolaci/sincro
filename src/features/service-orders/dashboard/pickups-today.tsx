import Link from "next/link";
import { CalendarClock, CheckCircle2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { fetchPickupsToday } from "@/features/service-orders/dashboard-queries";
import { formatHourSP } from "@/features/service-orders/dashboard-utils";
import { PickupTodayActions } from "./pickup-today-actions";

type PickupsTodayProps = {
  businessUnitId: string;
  canViewRevenue: boolean;
  canUpdate: boolean;
  technicianId?: string;
};

export async function PickupsToday({
  businessUnitId,
  canViewRevenue,
  canUpdate,
  technicianId,
}: PickupsTodayProps) {
  const supabase = await createClient();
  const data = await fetchPickupsToday(supabase, businessUnitId, { canViewRevenue, technicianId });
  const totalTodayBucket = data.overdueCount + data.todayCount;
  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";

  return (
    <section
      aria-label="Retiradas de hoje"
      className="bg-card border-border mb-5 overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="border-cyan-500/30 bg-cyan-500/10 text-cyan-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <CalendarClock className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-foreground truncate text-sm font-bold tracking-tight sm:text-base">
              Retiradas de hoje
            </h2>
            <p className="text-muted text-xs">
              Horários combinados com o cliente para buscar o equipamento.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Link
            href={`/ordens-de-servico?view=list&filtro=pickup_today${techQuery}`}
            className={`inline-flex items-center rounded-full border px-2.5 py-1 font-semibold transition-colors ${
              data.overdueCount > 0
                ? "border-red-500/35 bg-red-500/15 text-red-300 hover:bg-red-500/25"
                : totalTodayBucket > 0
                  ? "border-cyan-500/35 bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25"
                  : "border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            Hoje: {totalTodayBucket}
          </Link>
          <span className="border-border bg-surface text-muted inline-flex items-center rounded-full border px-2.5 py-1 font-medium">
            Amanhã: {data.tomorrowCount}
          </span>
        </div>
      </header>

      {data.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-8 text-center">
          <span className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <p className="text-foreground text-sm font-semibold">
            Nenhuma retirada agendada para hoje ou amanhã
          </p>
          <p className="text-muted mt-0.5 text-xs">
            Agende horários na ficha das O.S. prontas para organizar a fila do balcão.
          </p>
        </div>
      ) : (
        <div className="divide-border divide-y">
          {data.items.map((item) => {
            const deviceLabel = [item.equipmentName, item.modelName].filter(Boolean).join(" · ");
            const timeLabel =
              item.pickupState === "tomorrow"
                ? `Amanhã ${formatHourSP(item.pickupScheduledAt)}`
                : item.pickupState === "overdue"
                  ? `${formatHourSP(item.pickupScheduledAt)} (atrasada)`
                  : formatHourSP(item.pickupScheduledAt);

            return (
              <div
                key={item.id}
                className="hover:bg-surface-elevated/50 flex flex-col gap-2.5 px-4 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md border px-2 py-0.5 text-xs font-bold tabular-nums ${
                        item.pickupState === "overdue"
                          ? "border-red-500/35 bg-red-500/15 text-red-300"
                          : item.pickupState === "today"
                            ? "border-cyan-500/35 bg-cyan-500/15 text-cyan-300"
                            : "border-border bg-surface-elevated text-muted"
                      }`}
                    >
                      {timeLabel}
                    </span>
                    <Link
                      href={`/ordens-de-servico/${item.id}`}
                      className="text-foreground hover:text-primary text-sm font-bold"
                    >
                      {item.number}
                    </Link>
                    <span className="text-foreground truncate text-sm font-medium">
                      {item.customerName}
                    </span>
                  </div>

                  <div className="text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    <span className="truncate">{deviceLabel}</span>
                    {canViewRevenue && item.remainingAmount !== null && (
                      <span className="text-foreground font-semibold tabular-nums">
                        {formatCurrency(item.remainingAmount)} a receber
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  <PickupTodayActions
                    orderId={item.id}
                    orderNumber={item.number}
                    statusCode={item.statusCode}
                    needsBilling={item.needsBilling}
                    canUpdate={canUpdate}
                    initialPickupAt={item.pickupScheduledAt}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function PickupsTodaySkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando retiradas de hoje"
      className="bg-card border-border mb-5 overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 flex items-center justify-between border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <div className="bg-surface-elevated h-8 w-8 animate-pulse rounded-lg" />
          <div className="space-y-1.5">
            <div className="bg-surface-elevated h-4 w-36 animate-pulse rounded" />
            <div className="bg-surface-elevated h-3 w-52 animate-pulse rounded" />
          </div>
        </div>
        <div className="flex gap-1.5">
          <div className="bg-surface-elevated h-6 w-16 animate-pulse rounded-full" />
          <div className="bg-surface-elevated h-6 w-20 animate-pulse rounded-full" />
        </div>
      </div>
      <div className="divide-border divide-y">
        {[1, 2].map((i) => (
          <div key={i} className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
            <div className="bg-surface-elevated h-4 w-56 animate-pulse rounded" />
            <div className="bg-surface-elevated h-8 w-28 animate-pulse rounded-lg" />
          </div>
        ))}
      </div>
    </section>
  );
}

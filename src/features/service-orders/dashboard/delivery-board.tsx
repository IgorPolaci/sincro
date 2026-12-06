import Link from "next/link";
import { ArrowRight, CalendarClock, CheckCircle2 } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getInitials, getStatusColorStyle } from "@/features/service-orders/board-utils";
import { fetchDeliveriesBoard } from "@/features/service-orders/dashboard-queries";
import { formatAge, formatTodayHourSP } from "@/features/service-orders/dashboard-utils";
import { DeliveryRowActions } from "./delivery-row-actions";

type DeliveryBoardProps = {
  businessUnitId: string;
  canUpdate: boolean;
  technicianId?: string;
};

function plural(count: number, singular: string, pluralForm: string): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export async function DeliveryBoard({ businessUnitId, canUpdate, technicianId }: DeliveryBoardProps) {
  const supabase = await createClient();
  const data = await fetchDeliveriesBoard(supabase, businessUnitId, { technicianId });
  const now = new Date();
  const seeAllFilter = data.lateCount > 0 ? "late" : "due_today";
  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";

  return (
    <section
      aria-label="Entregas de hoje e atrasadas"
      className="bg-card border-border mb-5 overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 flex flex-col gap-3 border-b px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="border-primary/30 bg-primary/10 text-primary inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <CalendarClock className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-foreground truncate text-sm font-bold tracking-tight sm:text-base">
              Entregas de hoje e atrasadas
            </h2>
            <p className="text-muted text-xs">
              Priorize prazos vencidos e retiradas agendadas para hoje.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <Link
            href={`/ordens-de-servico?view=list&filtro=late${techQuery}`}
            className={`inline-flex items-center rounded-full border px-2.5 py-1 font-semibold transition-colors ${
              data.lateCount > 0
                ? "border-red-500/35 bg-red-500/15 text-red-300 hover:bg-red-500/25"
                : "border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            {plural(data.lateCount, "atrasada", "atrasadas")}
          </Link>
          <Link
            href={`/ordens-de-servico?view=list&filtro=due_today${techQuery}`}
            className={`inline-flex items-center rounded-full border px-2.5 py-1 font-semibold transition-colors ${
              data.todayCount > 0
                ? "border-amber-500/35 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                : "border-border bg-surface text-muted hover:text-foreground"
            }`}
          >
            {data.todayCount} hoje
          </Link>
          <Link
            href={`/ordens-de-servico?view=list&filtro=no_deadline${techQuery}`}
            className="border-border bg-surface text-muted hover:text-foreground inline-flex items-center rounded-full border px-2.5 py-1 font-medium transition-colors"
          >
            {data.noDeadlineCount} sem prazo
          </Link>
        </div>
      </header>

      {data.items.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
          <span className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <p className="text-foreground text-sm font-semibold">Nenhuma entrega pendente hoje</p>
          <p className="text-muted mt-1 text-xs">
            Não há ordens de serviço atrasadas ou com prazo previsto para hoje.
          </p>
        </div>
      ) : (
        <div className="divide-border divide-y">
          {data.items.map((item) => {
            const statusStyle = getStatusColorStyle(item.statusColor);
            const deviceLabel = [item.equipmentName, item.modelName].filter(Boolean).join(" · ");
            const deadlineLabel =
              item.deliveryState === "late"
                ? `atrasada há ${formatAge(item.estimatedDeliveryAt, now)}`
                : formatTodayHourSP(item.estimatedDeliveryAt);

            return (
              <div
                key={item.id}
                className="hover:bg-surface-elevated/50 flex flex-col gap-3 px-4 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-5"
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
                      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${statusStyle.badgeClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${statusStyle.dotClass}`} />
                      {item.statusName}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                    <span className="text-muted truncate">{deviceLabel}</span>
                    <span
                      className={`font-semibold tabular-nums ${
                        item.deliveryState === "late" ? "text-red-400" : "text-amber-400"
                      }`}
                    >
                      {deadlineLabel}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center justify-between gap-3 sm:justify-end">
                  <span
                    title={item.technicianName ? `Técnico: ${item.technicianName}` : "Sem técnico"}
                    className="border-border bg-surface-elevated text-foreground inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold"
                  >
                    {getInitials(item.technicianName)}
                  </span>

                  <DeliveryRowActions
                    orderId={item.id}
                    orderNumber={item.number}
                    customerName={item.customerName}
                    customerPhone={item.customerPhone}
                    customerWhatsapp={item.customerWhatsapp}
                    equipmentName={item.equipmentName}
                    statusCode={item.statusCode}
                    needsBilling={item.needsBilling}
                    canUpdate={canUpdate}
                    publicToken={item.publicToken}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {data.totalMatching > data.items.length && (
        <footer className="border-border bg-surface/60 flex items-center justify-end border-t px-4 py-2.5 sm:px-5">
          <Link
            href={`/ordens-de-servico?view=list&filtro=${seeAllFilter}${techQuery}`}
            className="text-primary hover:text-primary-dark inline-flex items-center gap-1 text-xs font-semibold transition-colors"
          >
            Ver todos ({data.totalMatching})
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </footer>
      )}
    </section>
  );
}

export function DeliveryBoardSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando entregas"
      className="bg-card border-border mb-5 overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <div className="bg-surface-elevated h-8 w-8 animate-pulse rounded-lg" />
          <div className="space-y-1.5">
            <div className="bg-surface-elevated h-4 w-48 animate-pulse rounded" />
            <div className="bg-surface-elevated h-3 w-64 animate-pulse rounded" />
          </div>
        </div>
        <div className="flex gap-2">
          <div className="bg-surface-elevated h-6 w-20 animate-pulse rounded-full" />
          <div className="bg-surface-elevated h-6 w-16 animate-pulse rounded-full" />
          <div className="bg-surface-elevated h-6 w-20 animate-pulse rounded-full" />
        </div>
      </div>
      <div className="divide-border divide-y">
        {[1, 2, 3].map((row) => (
          <div key={row} className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
            <div className="space-y-2">
              <div className="bg-surface-elevated h-4 w-56 animate-pulse rounded" />
              <div className="bg-surface-elevated h-3 w-40 animate-pulse rounded" />
            </div>
            <div className="flex items-center gap-2">
              <div className="bg-surface-elevated h-7 w-7 animate-pulse rounded-full" />
              <div className="bg-surface-elevated h-8 w-24 animate-pulse rounded-lg" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

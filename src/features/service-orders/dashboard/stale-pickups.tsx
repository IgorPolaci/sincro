import Link from "next/link";
import { ArrowRight, Download, PackageCheck, Timer } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { STALE_PICKUP_DAYS } from "@/features/service-orders/dashboard-config";
import { fetchStalePickups } from "@/features/service-orders/dashboard-queries";
import { formatAge } from "@/features/service-orders/dashboard-utils";
import { StalePickupActions } from "./stale-pickup-actions";

type StalePickupsProps = {
  businessUnitId: string;
  canViewRevenue: boolean;
  canUpdate: boolean;
  canExport: boolean;
  technicianId?: string;
};

export async function StalePickups({
  businessUnitId,
  canViewRevenue,
  canUpdate,
  canExport,
  technicianId,
}: StalePickupsProps) {
  const supabase = await createClient();
  const data = await fetchStalePickups(supabase, businessUnitId, { canViewRevenue, technicianId });
  const now = new Date();
  const [d7, d15, d30] = STALE_PICKUP_DAYS;
  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";

  const summaryHeader =
    canViewRevenue && data.receivableTotal !== null
      ? `${data.buckets.totalCount} ${data.buckets.totalCount === 1 ? "aparelho" : "aparelhos"} · ${formatCurrency(data.receivableTotal)} a receber`
      : `${data.buckets.totalCount} ${data.buckets.totalCount === 1 ? "aparelho aguardando" : "aparelhos aguardando"}`;

  const bucketChips = [
    {
      label: `0–${d7 - 1}d: ${data.buckets.recent}`,
      className: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25",
    },
    {
      label: `${d7}–${d15 - 1}d: ${data.buckets["7_14"]}`,
      className: "border-amber-500/30 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25",
    },
    {
      label: `${d15}–${d30 - 1}d: ${data.buckets["15_29"]}`,
      className: "border-orange-500/30 bg-orange-500/15 text-orange-300 hover:bg-orange-500/25",
    },
    {
      label: `${d30}+d: ${data.buckets["30_plus"]}`,
      className: "border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25",
    },
  ];

  return (
    <section
      aria-label="Parados aguardando retirada"
      className="bg-card border-border flex flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 space-y-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="border-amber-500/30 bg-amber-500/10 text-amber-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
              <Timer className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-foreground truncate text-sm font-bold tracking-tight sm:text-base">
                Parados aguardando retirada
              </h2>
              <p className="text-muted truncate text-xs font-medium">{summaryHeader}</p>
            </div>
          </div>

          {canExport && (
            <a
              href="/api/assistencia/retiradas.csv"
              className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exportar lista</span>
            </a>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          {bucketChips.map((chip) => (
            <Link
              key={chip.label}
              href={`/ordens-de-servico?view=list&filtro=stale_pickup${techQuery}`}
              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums transition-colors ${chip.className}`}
            >
              {chip.label}
            </Link>
          ))}
        </div>
      </header>

      {data.items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-4">
          <EmptyState
            title="Nenhum aparelho parado na retirada"
            description="Quando uma O.S. estiver pronta aguardando o cliente, ela aparecerá aqui."
          />
        </div>
      ) : (
        <div className="divide-border flex-1 divide-y">
          {data.items.map((item) => {
            const deviceLabel = [item.equipmentName, item.modelName].filter(Boolean).join(" · ");
            const daysToneClass =
              item.bucketTone === "red"
                ? "text-red-400"
                : item.bucketTone === "amber"
                  ? "text-amber-400"
                  : item.bucketTone === "cyan"
                    ? "text-cyan-400"
                    : "text-emerald-400";

            return (
              <div
                key={item.id}
                className="hover:bg-surface-elevated/50 flex flex-col gap-2.5 px-4 py-3 transition-colors sm:flex-row sm:items-center sm:justify-between sm:px-5"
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
                    <span className={`text-xs font-semibold tabular-nums ${daysToneClass}`}>
                      parado há {item.daysWaiting}d
                    </span>
                  </div>

                  <div className="text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    <span className="truncate">{deviceLabel}</span>
                    {canViewRevenue && item.remainingAmount !== null && (
                      <span className="text-foreground font-semibold tabular-nums">
                        {formatCurrency(item.remainingAmount)}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <PackageCheck className="h-3 w-3" />
                      {item.lastContactAt
                        ? `último contato há ${formatAge(item.lastContactAt, now)}`
                        : "sem cobrança"}
                    </span>
                  </div>
                </div>

                <div className="shrink-0">
                  <StalePickupActions
                    orderId={item.id}
                    orderNumber={item.number}
                    customerName={item.customerName}
                    customerPhone={item.customerPhone}
                    customerWhatsapp={item.customerWhatsapp}
                    equipmentName={item.equipmentName}
                    daysWaiting={item.daysWaiting}
                    reminderTone={item.reminderTone}
                    canUpdate={canUpdate}
                    publicToken={item.publicToken}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {data.buckets.totalCount > data.items.length && (
        <footer className="border-border bg-surface/60 flex items-center justify-end border-t px-4 py-2.5 sm:px-5">
          <Link
            href={`/ordens-de-servico?view=list&filtro=stale_pickup${techQuery}`}
            className="text-primary hover:text-primary-dark inline-flex items-center gap-1 text-xs font-semibold transition-colors"
          >
            Ver todos ({data.buckets.totalCount})
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </footer>
      )}
    </section>
  );
}

export function StalePickupsSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando aparelhos parados"
      className="bg-card border-border overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 space-y-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <div className="bg-surface-elevated h-8 w-8 animate-pulse rounded-lg" />
          <div className="space-y-1.5">
            <div className="bg-surface-elevated h-4 w-44 animate-pulse rounded" />
            <div className="bg-surface-elevated h-3 w-32 animate-pulse rounded" />
          </div>
        </div>
        <div className="flex gap-1.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="bg-surface-elevated h-5 w-16 animate-pulse rounded-full" />
          ))}
        </div>
      </div>
      <div className="divide-border divide-y">
        {[1, 2, 3].map((row) => (
          <div key={row} className="flex items-center justify-between gap-4 px-4 py-3.5 sm:px-5">
            <div className="space-y-2">
              <div className="bg-surface-elevated h-4 w-48 animate-pulse rounded" />
              <div className="bg-surface-elevated h-3 w-36 animate-pulse rounded" />
            </div>
            <div className="bg-surface-elevated h-8 w-24 animate-pulse rounded-lg" />
          </div>
        ))}
      </div>
    </section>
  );
}

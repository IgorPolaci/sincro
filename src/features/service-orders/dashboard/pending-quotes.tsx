import Link from "next/link";
import { ArrowRight, FileClock } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { fetchPendingQuotes } from "@/features/service-orders/dashboard-queries";
import { formatAge } from "@/features/service-orders/dashboard-utils";
import { PendingQuoteActions } from "./pending-quote-actions";

type PendingQuotesProps = {
  businessUnitId: string;
  canViewRevenue: boolean;
  canUpdate: boolean;
  canCancel: boolean;
  technicianId?: string;
};

export async function PendingQuotes({
  businessUnitId,
  canViewRevenue,
  canUpdate,
  canCancel,
  technicianId,
}: PendingQuotesProps) {
  const supabase = await createClient();
  const data = await fetchPendingQuotes(supabase, businessUnitId, { canViewRevenue, technicianId });
  const now = new Date();
  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";

  const headerSubtitle =
    canViewRevenue && data.totalAmount !== null
      ? `${formatCurrency(data.totalAmount)} parados em ${data.totalCount} ${data.totalCount === 1 ? "orçamento" : "orçamentos"}`
      : `${data.totalCount} ${data.totalCount === 1 ? "orçamento aguardando" : "orçamentos aguardando"} há +48h`;

  const chips = [
    {
      label: `48–72h: ${data.buckets["48_72h"]}`,
      className: "border-amber-500/30 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25",
    },
    {
      label: `3–7d: ${data.buckets["3_7d"]}`,
      className: "border-orange-500/30 bg-orange-500/15 text-orange-300 hover:bg-orange-500/25",
    },
    {
      label: `>7d: ${data.buckets.over_7d}`,
      className: "border-red-500/30 bg-red-500/15 text-red-300 hover:bg-red-500/25",
    },
  ];

  return (
    <section
      aria-label="Orçamentos sem resposta"
      className="bg-card border-border flex flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 space-y-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <span className="border-cyan-500/30 bg-cyan-500/10 text-cyan-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <FileClock className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 className="text-foreground truncate text-sm font-bold tracking-tight sm:text-base">
              Orçamentos sem resposta
            </h2>
            <p className="text-muted truncate text-xs font-medium">{headerSubtitle}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          {chips.map((chip) => (
            <Link
              key={chip.label}
              href={`/ordens-de-servico?view=list&filtro=quote_pending${techQuery}`}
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
            title="Nenhum orçamento parado há +48h"
            description="Todos os orçamentos enviados estão dentro do prazo de resposta."
          />
        </div>
      ) : (
        <div className="divide-border flex-1 divide-y">
          {data.items.map((item) => {
            const deviceLabel = [item.equipmentName, item.modelName].filter(Boolean).join(" · ");
            const totalFormatted =
              canViewRevenue && item.total !== null ? formatCurrency(item.total) : null;
            const ageToneClass =
              item.hoursWaiting > 168
                ? "text-red-400"
                : item.hoursWaiting >= 72
                  ? "text-orange-400"
                  : "text-amber-400";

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
                    <span className={`text-xs font-semibold tabular-nums ${ageToneClass}`}>
                      aguardando há {formatAge(item.approvalRequestedAt, now)}
                    </span>
                  </div>

                  <div className="text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    <span className="truncate">{deviceLabel}</span>
                    {totalFormatted && (
                      <span className="text-foreground font-semibold tabular-nums">
                        {totalFormatted}
                      </span>
                    )}
                  </div>
                </div>

                <div className="shrink-0">
                  <PendingQuoteActions
                    orderId={item.id}
                    orderNumber={item.number}
                    customerName={item.customerName}
                    customerPhone={item.customerPhone}
                    customerWhatsapp={item.customerWhatsapp}
                    equipmentName={item.equipmentName}
                    totalFormatted={totalFormatted}
                    canUpdate={canUpdate}
                    canCancel={canCancel}
                    publicToken={item.publicToken}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {data.totalCount > data.items.length && (
        <footer className="border-border bg-surface/60 flex items-center justify-end border-t px-4 py-2.5 sm:px-5">
          <Link
            href={`/ordens-de-servico?view=list&filtro=quote_pending${techQuery}`}
            className="text-primary hover:text-primary-dark inline-flex items-center gap-1 text-xs font-semibold transition-colors"
          >
            Ver todos ({data.totalCount})
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </footer>
      )}
    </section>
  );
}

export function PendingQuotesSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando orçamentos sem resposta"
      className="bg-card border-border overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 space-y-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center gap-2.5">
          <div className="bg-surface-elevated h-8 w-8 animate-pulse rounded-lg" />
          <div className="space-y-1.5">
            <div className="bg-surface-elevated h-4 w-44 animate-pulse rounded" />
            <div className="bg-surface-elevated h-3 w-36 animate-pulse rounded" />
          </div>
        </div>
        <div className="flex gap-1.5">
          {[1, 2, 3].map((i) => (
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
            <div className="bg-surface-elevated h-8 w-36 animate-pulse rounded-lg" />
          </div>
        ))}
      </div>
    </section>
  );
}

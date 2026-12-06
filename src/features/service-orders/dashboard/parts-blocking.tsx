import Link from "next/link";
import { ArrowRight, PackageX } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { fetchPartsBlockingSummary } from "@/features/service-orders/dashboard-queries";

type PartsBlockingProps = {
  businessUnitId: string;
  canViewRevenue: boolean;
  canViewReports: boolean;
  technicianId?: string;
};

export async function PartsBlocking({
  businessUnitId,
  canViewRevenue,
  canViewReports,
  technicianId,
}: PartsBlockingProps) {
  const supabase = await createClient();
  const data = await fetchPartsBlockingSummary(supabase, businessUnitId, {
    canViewRevenue,
    technicianId,
  });

  const techQuery = technicianId ? `&tecnico=${encodeURIComponent(technicianId)}` : "";
  const footerHref = canViewReports
    ? "/relatorios/assistencia/pecas"
    : `/ordens-de-servico?view=list&grupo=aguardando_peca${techQuery}`;
  const footerLabel = canViewReports ? "Abrir relatório de peças" : "Ver O.S. aguardando peça";

  return (
    <section
      aria-label="Peças travando a bancada"
      className="bg-card border-border flex flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/20"
    >
      <header className="border-border bg-surface-elevated/60 space-y-3 border-b px-4 py-3.5 sm:px-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="border-amber-500/30 bg-amber-500/10 text-amber-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
              <PackageX className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-foreground truncate text-sm font-bold tracking-tight sm:text-base">
                Peças travando a bancada
              </h2>
              <p className="text-muted truncate text-xs font-medium">
                Demanda de O.S. abertas acima do estoque atual da unidade
              </p>
            </div>
          </div>

          <span
            className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs font-semibold tabular-nums ${
              data.totalBlockedOrders > 0
                ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                : "border-border bg-surface text-muted"
            }`}
          >
            {data.totalBlockedOrders} O.S.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold">
          <span className="border-border bg-surface text-foreground inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums">
            {data.totalShortageItems} {data.totalShortageItems === 1 ? "item" : "itens"} em falta (
            {data.totalMissingUnits} un.)
          </span>
          {canViewRevenue && data.totalBlockedRevenue !== null && data.totalBlockedRevenue > 0 && (
            <span className="border-primary/35 bg-primary/10 text-primary inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums">
              {formatCurrency(data.totalBlockedRevenue)} travados
            </span>
          )}
          {data.waitingWithoutPartsCount > 0 && (
            <Link
              href={`/ordens-de-servico?view=list&grupo=aguardando_peca${techQuery}`}
              className="border-red-500/35 bg-red-500/15 text-red-300 hover:bg-red-500/25 inline-flex items-center rounded-full border px-2.5 py-0.5 tabular-nums transition-colors"
            >
              {data.waitingWithoutPartsCount} sem peça lançada
            </Link>
          )}
        </div>
      </header>

      {data.items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-4">
          <EmptyState
            title={
              data.waitingWithoutPartsCount > 0
                ? "O.S. aguardando peça sem item vinculado"
                : "Nenhuma peça em falta"
            }
            description={
              data.waitingWithoutPartsCount > 0
                ? `Há ${data.waitingWithoutPartsCount} O.S. na etapa de peça sem produto lançado na ficha.`
                : "Todas as peças pendentes nas O.S. em aberto possuem saldo disponível no estoque."
            }
          />
        </div>
      ) : (
        <div className="divide-border flex-1 divide-y">
          {data.items.map((item) => (
            <div
              key={item.productId}
              className="hover:bg-surface-elevated/50 flex items-center justify-between gap-3 px-4 py-3 transition-colors sm:px-5"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-foreground truncate text-sm font-semibold">
                    {item.productName}
                  </span>
                  {item.isUrgent && (
                    <span className="rounded-full border border-red-500/35 bg-red-500/15 px-2 py-0.5 text-[10px] font-bold text-red-300">
                      Urgente
                    </span>
                  )}
                </div>
                <div className="text-muted flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs tabular-nums">
                  <span>SKU: {item.sku}</span>
                  <span>
                    Demanda {item.totalDemand} · Saldo {item.currentStock}
                  </span>
                  <span>
                    {item.blockedOrdersCount}{" "}
                    {item.blockedOrdersCount === 1 ? "O.S." : "O.S.s"}
                  </span>
                </div>
              </div>

              <span className="shrink-0 rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-xs font-bold text-amber-300 tabular-nums">
                Faltam {item.shortage}
              </span>
            </div>
          ))}
        </div>
      )}

      <footer className="border-border bg-surface/60 flex items-center justify-end border-t px-4 py-2.5 sm:px-5">
        <Link
          href={footerHref}
          className="text-primary hover:text-primary-dark inline-flex items-center gap-1 text-xs font-semibold transition-colors"
        >
          {footerLabel}
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </footer>
    </section>
  );
}

export function PartsBlockingSkeleton() {
  return (
    <section
      aria-busy="true"
      aria-label="Carregando peças em falta"
      className="bg-card border-border overflow-hidden rounded-2xl border"
    >
      <div className="border-border bg-surface-elevated/60 space-y-2 border-b px-4 py-3.5 sm:px-5">
        <div className="bg-surface-elevated h-4 w-44 animate-pulse rounded" />
        <div className="flex gap-2">
          <div className="bg-surface-elevated h-5 w-32 animate-pulse rounded-full" />
        </div>
      </div>
      <div className="divide-border divide-y">
        {Array.from({ length: 4 }).map((_, index) => (
          <div key={index} className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div className="space-y-1.5">
              <div className="bg-surface-elevated h-4 w-48 animate-pulse rounded" />
              <div className="bg-surface-elevated h-3 w-36 animate-pulse rounded" />
            </div>
            <div className="bg-surface-elevated h-6 w-20 animate-pulse rounded-full" />
          </div>
        ))}
      </div>
    </section>
  );
}

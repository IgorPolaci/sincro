import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock } from "lucide-react";
import { MhLogo } from "@/components/brand/mh-logo";
import { requireProfile } from "@/lib/auth";
import { MH_BRAND } from "@/lib/brand";
import { getBusinessUnitContext } from "@/lib/business-units";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import {
  fetchDeliveredTodayCount,
  fetchDeliveriesBoard,
  fetchStalePickups,
} from "@/features/service-orders/dashboard-queries";
import { formatAge, maskCustomerName } from "@/features/service-orders/dashboard-utils";
import {
  BenchFunnel,
  BenchFunnelSkeleton,
} from "@/features/service-orders/dashboard/bench-funnel";
import { TvRefresher } from "@/features/service-orders/dashboard/tv-refresher";

export const dynamic = "force-dynamic";
export const metadata = {
  title: `Modo TV · ${MH_BRAND.name}`,
  robots: { index: false, follow: false },
};

export default async function TvModePage() {
  await requireProfile();
  const { current } = await getBusinessUnitContext();

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    redirect("/dashboard");
  }

  if (!(await can({ businessUnitId: current.id }, "service_order.view"))) {
    redirect("/dashboard?acesso=negado");
  }

  const supabase = await createClient();
  const [deliveries, stalePickups, deliveredTodayCount] = await Promise.all([
    fetchDeliveriesBoard(supabase, current.id),
    fetchStalePickups(supabase, current.id, { canViewRevenue: false }),
    fetchDeliveredTodayCount(supabase, current.id),
  ]);

  const now = new Date();
  const lateOrders = deliveries.items
    .filter((item) => item.deliveryState === "late")
    .slice(0, 8);
  const readyOrders = stalePickups.items.slice(0, 6);

  return (
    <main className="dashboard-shell theme-mh min-h-screen">
      <TvRefresher
        headerLeft={
          <div className="flex items-center gap-4">
            <MhLogo variant="mark" size={52} priority />
            <div>
              <p className="text-primary text-xs font-bold tracking-widest uppercase">
                Painel da Bancada
              </p>
              <h1 className="text-foreground text-xl font-black tracking-tight sm:text-2xl 2xl:text-3xl">
                {current.name}
              </h1>
            </div>
          </div>
        }
        headerCounters={
          <div className="flex flex-wrap items-center gap-3">
            <div className="border-amber-500/35 bg-amber-500/10 rounded-xl border px-4 py-2 text-center">
              <p className="text-xs font-semibold text-amber-300 uppercase">Entregas hoje</p>
              <p className="text-foreground text-2xl font-black tabular-nums 2xl:text-3xl">
                {deliveries.todayCount}
              </p>
            </div>
            <div className="border-emerald-500/35 bg-emerald-500/10 rounded-xl border px-4 py-2 text-center">
              <p className="text-xs font-semibold text-emerald-300 uppercase">Entregues hoje</p>
              <p className="text-foreground text-2xl font-black tabular-nums 2xl:text-3xl">
                {deliveredTodayCount}
              </p>
            </div>
          </div>
        }
      >
        <Suspense fallback={<BenchFunnelSkeleton />}>
          <BenchFunnel businessUnitId={current.id} />
        </Suspense>

        <div className="grid flex-1 gap-5 lg:grid-cols-2">
          {/* Coluna Atrasadas (máx 8, dados mascarados para privacidade) */}
          <section className="border-border bg-card flex flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/30">
            <header className="border-border bg-surface-elevated/60 flex items-center justify-between border-b px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="border-red-500/40 bg-red-500/15 text-red-400 inline-flex h-10 w-10 items-center justify-center rounded-xl border">
                  <AlertTriangle className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-foreground text-lg font-black tracking-tight 2xl:text-xl">
                    Atrasadas
                  </h2>
                  <p className="text-muted text-xs">Prioridade imediata na bancada</p>
                </div>
              </div>
              <span className="rounded-full border border-red-500/35 bg-red-500/15 px-3 py-1 text-base font-black text-red-300 tabular-nums">
                {deliveries.lateCount}
              </span>
            </header>

            {lateOrders.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <CheckCircle2 className="mb-3 h-10 w-10 text-emerald-400" />
                <p className="text-foreground text-lg font-bold">Nenhuma O.S. atrasada</p>
              </div>
            ) : (
              <div className="divide-border divide-y">
                {lateOrders.map((item) => {
                  const device = [item.equipmentName, item.modelName].filter(Boolean).join(" · ");
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-4 px-5 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-3">
                          <span className="text-foreground text-lg font-black tracking-tight tabular-nums 2xl:text-xl">
                            {item.number}
                          </span>
                          <span className="text-foreground truncate text-base font-semibold 2xl:text-lg">
                            {maskCustomerName(item.customerName)}
                          </span>
                        </div>
                        <p className="text-muted truncate text-sm 2xl:text-base">{device}</p>
                      </div>
                      <span className="shrink-0 rounded-lg border border-red-500/35 bg-red-500/15 px-3 py-1 text-sm font-bold text-red-300 tabular-nums 2xl:text-base">
                        -{formatAge(item.estimatedDeliveryAt, now)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Coluna Prontas para retirada (contagem + máx 6 mais antigas) */}
          <section className="border-border bg-card flex flex-col overflow-hidden rounded-2xl border shadow-xl shadow-black/30">
            <header className="border-border bg-surface-elevated/60 flex items-center justify-between border-b px-5 py-4">
              <div className="flex items-center gap-3">
                <span className="border-emerald-500/40 bg-emerald-500/15 text-emerald-400 inline-flex h-10 w-10 items-center justify-center rounded-xl border">
                  <Clock className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-foreground text-lg font-black tracking-tight 2xl:text-xl">
                    Prontas para retirada
                  </h2>
                  <p className="text-muted text-xs">Equipamentos mais antigos aguardando cliente</p>
                </div>
              </div>
              <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 text-base font-black text-emerald-300 tabular-nums">
                {stalePickups.buckets.totalCount}
              </span>
            </header>

            {readyOrders.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center p-10 text-center">
                <CheckCircle2 className="mb-3 h-10 w-10 text-emerald-400" />
                <p className="text-foreground text-lg font-bold">
                  Nenhum aparelho aguardando retirada
                </p>
              </div>
            ) : (
              <div className="divide-border divide-y">
                {readyOrders.map((item) => {
                  const device = [item.equipmentName, item.modelName].filter(Boolean).join(" · ");
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-4 px-5 py-3.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-3">
                          <span className="text-foreground text-lg font-black tracking-tight tabular-nums 2xl:text-xl">
                            {item.number}
                          </span>
                          <span className="text-foreground truncate text-base font-semibold 2xl:text-lg">
                            {maskCustomerName(item.customerName)}
                          </span>
                        </div>
                        <p className="text-muted truncate text-sm 2xl:text-base">{device}</p>
                      </div>
                      <span
                        className={`shrink-0 rounded-lg border px-3 py-1 text-sm font-bold tabular-nums 2xl:text-base ${
                          item.daysWaiting >= 30
                            ? "border-red-500/35 bg-red-500/15 text-red-300"
                            : item.daysWaiting >= 7
                              ? "border-amber-500/35 bg-amber-500/15 text-amber-300"
                              : "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        há {item.daysWaiting}d
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </TvRefresher>
    </main>
  );
}

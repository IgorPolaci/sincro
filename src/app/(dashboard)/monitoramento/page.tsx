import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Activity } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/shared/page-header";
import { BenchFunnel, BenchFunnelSkeleton } from "@/features/service-orders/dashboard/bench-funnel";
import { DeliveryBoard, DeliveryBoardSkeleton } from "@/features/service-orders/dashboard/delivery-board";
import { MonitoringToolbar } from "@/features/service-orders/dashboard/monitoring-toolbar";
import { PartsBlocking, PartsBlockingSkeleton } from "@/features/service-orders/dashboard/parts-blocking";
import { PendingQuotes, PendingQuotesSkeleton } from "@/features/service-orders/dashboard/pending-quotes";
import { PickupsToday, PickupsTodaySkeleton } from "@/features/service-orders/dashboard/pickups-today";
import { PriorityOrders, PriorityOrdersSkeleton } from "@/features/service-orders/dashboard/priority-orders";
import { StalePickups, StalePickupsSkeleton } from "@/features/service-orders/dashboard/stale-pickups";
import { StuckBench, StuckBenchSkeleton } from "@/features/service-orders/dashboard/stuck-bench";
import { TriagePending, TriagePendingSkeleton } from "@/features/service-orders/dashboard/triage-pending";
import { fetchMonitoringTechnicians } from "@/features/service-orders/dashboard-queries";
import { SP_TIMEZONE } from "@/features/service-orders/dashboard-utils";
import { getMyPermissions, requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasPermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Painel de Monitoramento" };

const tecnicoParamSchema = z.union([z.uuid(), z.literal("none")]).optional().catch(undefined);

export default async function MonitoringPage({
  searchParams,
}: {
  searchParams: Promise<{ tecnico?: string }>;
}) {
  await requireAccess("monitoring.view", { unitType: "TECHNICAL_ASSISTANCE" });

  const [supabase, { current }, grantedPermissions, resolvedParams] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
    getMyPermissions(),
    searchParams,
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    redirect("/dashboard");
  }

  const activeTechId = tecnicoParamSchema.parse(resolvedParams?.tecnico?.trim() || undefined);
  const canViewRevenue = hasPermissionRequirement(grantedPermissions, ["finance.view", "report.view"]);
  const canUpdateServiceOrders = hasPermissionRequirement(grantedPermissions, "service_order.update");
  const canCancelServiceOrders = hasPermissionRequirement(grantedPermissions, "service_order.cancel");
  const canViewReports = hasPermissionRequirement(grantedPermissions, "report.view");

  const technicians = await fetchMonitoringTechnicians(supabase);
  const renderedAtLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date());

  return (
    <div className="space-y-2">
      <PageHeader
        title="Painel de Monitoramento"
        description="Filas vivas da bancada, entregas, retiradas, gargalos e prioridades da assistência."
        action={
          <span className="border-primary/35 bg-primary/10 text-primary inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold">
            <Activity className="h-3.5 w-3.5" />
            {current.name}
          </span>
        }
      />

      <MonitoringToolbar
        technicians={technicians}
        selectedTechnician={activeTechId ?? null}
        renderedAtLabel={renderedAtLabel}
      />

      <Suspense fallback={<BenchFunnelSkeleton />}>
        <BenchFunnel businessUnitId={current.id} technicianId={activeTechId} />
      </Suspense>

      <Suspense fallback={<DeliveryBoardSkeleton />}>
        <DeliveryBoard
          businessUnitId={current.id}
          canUpdate={canUpdateServiceOrders}
          technicianId={activeTechId}
        />
      </Suspense>

      <Suspense fallback={<PickupsTodaySkeleton />}>
        <PickupsToday
          businessUnitId={current.id}
          canViewRevenue={canViewRevenue}
          canUpdate={canUpdateServiceOrders}
          technicianId={activeTechId}
        />
      </Suspense>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Suspense fallback={<TriagePendingSkeleton />}>
          <TriagePending businessUnitId={current.id} technicianId={activeTechId} />
        </Suspense>

        <Suspense fallback={<StuckBenchSkeleton />}>
          <StuckBench businessUnitId={current.id} technicianId={activeTechId} />
        </Suspense>
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Suspense fallback={<PriorityOrdersSkeleton />}>
          <PriorityOrders businessUnitId={current.id} technicianId={activeTechId} />
        </Suspense>

        <Suspense fallback={<PartsBlockingSkeleton />}>
          <PartsBlocking
            businessUnitId={current.id}
            canViewRevenue={canViewRevenue}
            canViewReports={canViewReports}
            technicianId={activeTechId}
          />
        </Suspense>
      </div>

      <div className="mb-5 grid gap-4 lg:grid-cols-2">
        <Suspense fallback={<StalePickupsSkeleton />}>
          <StalePickups
            businessUnitId={current.id}
            canViewRevenue={canViewRevenue}
            canUpdate={canUpdateServiceOrders}
            canExport={canViewReports}
            technicianId={activeTechId}
          />
        </Suspense>

        <Suspense fallback={<PendingQuotesSkeleton />}>
          <PendingQuotes
            businessUnitId={current.id}
            canViewRevenue={canViewRevenue}
            canUpdate={canUpdateServiceOrders}
            canCancel={canCancelServiceOrders}
            technicianId={activeTechId}
          />
        </Suspense>
      </div>
    </div>
  );
}

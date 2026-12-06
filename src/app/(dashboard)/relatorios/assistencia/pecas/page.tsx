import Link from "next/link";
import {
  AlertTriangle,
  DollarSign,
  ExternalLink,
  PackageX,
  Wrench,
} from "lucide-react";
import { getMyPermissions } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasPermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { formatCurrency } from "@/lib/utils";
import { CLOSED_STATUS_CODES } from "@/features/service-orders/dashboard-config";
import { KpiCard } from "@/features/service-orders/reports/kpi-card";
import {
  computeShortages,
  type ShortageOpenOrderInput,
  type ShortagePendingPartInput,
} from "@/features/service-orders/reports/shortages";
import { ShortagesView } from "@/features/service-orders/reports/shortages-view";

export const metadata = { title: "Peças em falta · Relatórios da Assistência" };

type RawOpenOrderRow = {
  id: string | null;
  number: string | null;
  status_code: string | null;
  status_entered_at: string | null;
  estimated_delivery_at: string | null;
  total: number | null;
  customers: { name: string } | null;
};

export default async function PartsShortageReportPage() {
  const [supabase, { current }, grantedPermissions] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
    getMyPermissions(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return null;
  }

  const canViewRevenue = hasPermissionRequirement(grantedPermissions, [
    "finance.view",
    "report.view",
  ]);
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;

  const { data: openOrdersData } = await supabase
    .from("service_order_lifecycle")
    .select(
      "id,number,status_code,status_entered_at,estimated_delivery_at,total,customers(name)",
    )
    .eq("business_unit_id", current.id)
    .not("status_code", "in", closedInFilter)
    .limit(1000);

  const openOrders: ShortageOpenOrderInput[] = (
    (openOrdersData ?? []) as unknown as RawOpenOrderRow[]
  )
    .filter((row) => Boolean(row.id && row.number && row.status_code))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      customer_name: row.customers?.name ?? "Cliente não identificado",
      status_code: row.status_code!,
      status_entered_at: row.status_entered_at,
      estimated_delivery_at: row.estimated_delivery_at,
      total: row.total,
    }));

  const openIds = openOrders.map((o) => o.id);
  let pendingParts: ShortagePendingPartInput[] = [];
  const inventoryMap = new Map<string, number>();

  if (openIds.length > 0) {
    const { data: partsData } = await supabase
      .from("service_order_parts")
      .select("service_order_id,product_id,product_name,sku,quantity,inventory_applied")
      .eq("business_unit_id", current.id)
      .eq("inventory_applied", false)
      .is("removed_at", null)
      .in("service_order_id", openIds.slice(0, 500));

    pendingParts = (partsData ?? []) as ShortagePendingPartInput[];
    const productIds = Array.from(new Set(pendingParts.map((p) => p.product_id)));

    if (productIds.length > 0) {
      const { data: invData } = await supabase
        .from("inventory")
        .select("product_id,quantity")
        .eq("business_unit_id", current.id)
        .in("product_id", productIds);

      for (const inv of invData ?? []) {
        inventoryMap.set(inv.product_id, Number(inv.quantity ?? 0));
      }
    }
  }

  const report = computeShortages({
    openOrders,
    pendingParts,
    inventoryByProductId: inventoryMap,
  });

  return (
    <div className="space-y-5">
      <p className="text-muted text-xs">
        Visão em tempo real do estoque da unidade frente às peças pendentes nas O.S. em aberto (ignora o filtro de datas).
      </p>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Itens em falta"
          value={String(report.items.length)}
          helper={`${report.totalMissingUnits} unidade(s) faltante(s)`}
          tone={report.items.length > 0 ? "red" : "emerald"}
          icon={PackageX}
        />
        <KpiCard
          label="O.S. travadas por peça"
          value={String(report.totalBlockedOrders)}
          helper="Com demanda acima do estoque"
          tone={report.totalBlockedOrders > 0 ? "amber" : "default"}
          icon={Wrench}
        />
        {canViewRevenue && (
          <KpiCard
            label="Valor das O.S. travadas"
            value={formatCurrency(report.totalBlockedRevenue)}
            helper="Total em aberto aguardando reposição"
            tone="cyan"
            icon={DollarSign}
          />
        )}
        <KpiCard
          label="Aguardando peça sem peça definida"
          value={String(report.waitingWithoutParts.length)}
          helper="O.S. sem item cadastrado na aba Peças"
          tone={report.waitingWithoutParts.length > 0 ? "amber" : "default"}
          icon={AlertTriangle}
        />
      </section>

      {report.waitingWithoutParts.length > 0 && (
        <section className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>O.S. em &quot;Aguardando peça&quot; sem peça cadastrada — defina a peça</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {report.waitingWithoutParts.map((ord) => (
              <Link
                key={ord.id}
                href={`/ordens-de-servico/${ord.id}#pecas`}
                className="border-amber-500/40 bg-card text-foreground hover:border-primary inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors"
              >
                <span>{ord.number}</span>
                <span className="text-muted font-normal">· {ord.customerName} ({ord.daysWaiting}d)</span>
                <ExternalLink className="h-3 w-3 opacity-60" />
              </Link>
            ))}
          </div>
        </section>
      )}

      <ShortagesView items={report.items} canViewRevenue={canViewRevenue} />
    </div>
  );
}

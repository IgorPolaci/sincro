import { redirect } from "next/navigation";
import { AppHeader } from "@/components/layouts/app-header";
import { DeliverySidebar } from "@/components/layouts/delivery-sidebar";
import { BrandLogo } from "@/components/brand/brand-logo";
import { SetupRequired } from "@/components/shared/setup-required";
import { isSupabaseConfigured } from "@/lib/env";
import { requireProfile } from "@/lib/auth";
import { normalizeBrandName } from "@/lib/brand";
import { getBusinessUnitContext } from "@/lib/business-units";
import { getUnitBrand } from "@/lib/unit-brand";
import { getAdministrativeAppUrl } from "@/lib/domains";
import { getMyPermissions, hasOrgPermission, isOrgAdmin } from "@/lib/access";
import { hasPermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { fetchAlertSummary } from "@/features/service-orders/dashboard-queries";
import type { DashboardAlert } from "@/features/service-orders/dashboard-utils";
import { getActiveDeliveryOrderCount } from "@/features/delivery/panel-data";
import { OPERATIONAL_ROLE_LABELS, type AnyOperationalRoleCode } from "@/lib/permission-catalog";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) return <SetupRequired />;
  const [profile, unitContext] = await Promise.all([
    requireProfile(),
    getBusinessUnitContext(),
  ]);
  if (profile.must_change_password) redirect("/alterar-senha");
  if (!unitContext.hasSelection || !unitContext.current) {
    redirect(unitContext.hadRevokedSelection ? "/selecionar-negocio?motivo=unidade-revogada" : "/selecionar-negocio");
  }
  const [permissions, orgAdmin] = await Promise.all([
    getMyPermissions(unitContext.current.id),
    isOrgAdmin(),
  ]);
  const organization = profile.organizations as unknown as { name: string } | null;
  const currentUnit = {
    ...unitContext.current,
    name:
      unitContext.current.type === "TECHNICAL_ASSISTANCE" &&
      (unitContext.current.name === "Assistência Técnica" || /sincro/i.test(unitContext.current.name))
        ? normalizeBrandName(undefined)
        : normalizeBrandName(unitContext.current.name, unitContext.current.name),
  };
  const brand = await getUnitBrand(currentUnit);
  const selectionHref = getAdministrativeAppUrl("TECHNICAL_ASSISTANCE", "/selecionar-negocio");
  if (currentUnit.type === "STORE_DELIVERY") {
    const supabase = await createClient();
    const [orderCount, { data: portrait }, { data: membership }, canManageOrgUsers] = await Promise.all([
      permissions.includes("delivery.view") ? getActiveDeliveryOrderCount(currentUnit.id) : null,
      supabase.from("profiles").select("avatar_url").eq("id", profile.id).maybeSingle(),
      orgAdmin ? { data: null } : supabase.from("profile_business_units")
        .select("roles(name)").eq("profile_id", profile.id).eq("business_unit_id", currentUnit.id).maybeSingle(),
      orgAdmin && hasOrgPermission("user.manage"),
    ]);
    const role = (membership?.roles as { name?: string } | null)?.name;
    const roleLabel = role ? OPERATIONAL_ROLE_LABELS[role as AnyOperationalRoleCode] ?? role : "Loja e Delivery";

    return (
      <div className="dashboard-shell theme-delivery delivery-shell">
        <DeliverySidebar
          brand={brand}
          name={profile.name}
          avatarUrl={portrait?.avatar_url}
          role={orgAdmin ? "Administrador" : roleLabel}
          permissions={permissions}
          orderCount={orderCount}
          selectionHref={unitContext.canSwitchUnit || orgAdmin ? selectionHref : null}
          canManageOrgUsers={canManageOrgUsers}
        />
        <main className="dashboard-main delivery-main min-w-0 space-y-6 print:p-0">{children}</main>
      </div>
    );
  }

  let alerts: DashboardAlert[] = [];
  if (hasPermissionRequirement(permissions, "service_order.view")) {
    try {
      const supabase = await createClient();
      alerts = await fetchAlertSummary(supabase, currentUnit.id);
    } catch {
      alerts = [];
    }
  }

  return (
    <div className="dashboard-shell theme-mh flex min-h-screen flex-col">
      <AppHeader
        name={profile.name}
        organization={normalizeBrandName(organization?.name)}
        currentUnit={currentUnit}
        brand={brand}
        selectionHref={selectionHref}
        permissions={permissions}
        canSwitchUnit={unitContext.canSwitchUnit}
        canReturnToSelection={unitContext.canSwitchUnit || orgAdmin}
        isOrgAdmin={orgAdmin}
        alerts={alerts}
      />
      <main className="dashboard-main mx-auto w-full max-w-[1380px] flex-1 space-y-6 px-4 py-5 sm:px-6 lg:px-8 print:max-w-none print:p-0">
        {children}
      </main>
      <footer className="border-t border-white/8 py-3.5 print:hidden">
        <div className="mx-auto flex max-w-[1380px] items-center justify-center gap-3 px-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <BrandLogo brand={brand} size={28} />
          <span>{brand.name} · © {new Date().getFullYear()}</span>
        </div>
      </footer>
    </div>
  );
}

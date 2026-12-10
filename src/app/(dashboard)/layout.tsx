import { redirect } from "next/navigation";
import { AppHeader } from "@/components/layouts/app-header";
import { BrandLogo } from "@/components/brand/brand-logo";
import { SetupRequired } from "@/components/shared/setup-required";
import { isSupabaseConfigured } from "@/lib/env";
import { requireProfile } from "@/lib/auth";
import { normalizeBrandName } from "@/lib/brand";
import { getBusinessUnitContext } from "@/lib/business-units";
import { getUnitBrand } from "@/lib/unit-brand";
import { getAdministrativeAppUrl } from "@/lib/domains";
import { getMyPermissions, isOrgAdmin } from "@/lib/access";
import { hasPermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";
import { fetchAlertSummary } from "@/features/service-orders/dashboard-queries";
import type { DashboardAlert } from "@/features/service-orders/dashboard-utils";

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
  const isAssistance = currentUnit.type === "TECHNICAL_ASSISTANCE";
  const brand = await getUnitBrand(currentUnit);
  let alerts: DashboardAlert[] = [];
  if (
    isAssistance &&
    currentUnit.id &&
    hasPermissionRequirement(permissions, "service_order.view")
  ) {
    try {
      const supabase = await createClient();
      alerts = await fetchAlertSummary(supabase, currentUnit.id);
    } catch {
      alerts = [];
    }
  }

  return (
    <div className={`dashboard-shell flex min-h-screen flex-col ${isAssistance ? "theme-mh" : ""}`}>
      <AppHeader
        name={profile.name}
        organization={normalizeBrandName(organization?.name)}
        currentUnit={currentUnit}
        brand={brand}
        selectionHref={getAdministrativeAppUrl("TECHNICAL_ASSISTANCE", "/selecionar-negocio")}
        permissions={permissions}
        canSwitchUnit={unitContext.canSwitchUnit}
        canReturnToSelection={unitContext.canSwitchUnit || orgAdmin}
        isOrgAdmin={orgAdmin}
        alerts={alerts}
      />
      <main
        className={`dashboard-main mx-auto w-full flex-1 space-y-6 px-4 sm:px-6 lg:px-8 print:max-w-none print:p-0 ${
          isAssistance ? "max-w-[1380px] py-5" : "max-w-[1180px] py-8"
        }`}
      >
        {children}
      </main>
      {isAssistance && (
        <footer className="border-t border-white/8 py-3.5 print:hidden">
          <div className="mx-auto flex max-w-[1380px] items-center justify-center gap-3 px-4 text-xs text-slate-500 sm:px-6 lg:px-8">
            <BrandLogo brand={brand} size={28} />
            <span>
              {brand.name} · © {new Date().getFullYear()}
            </span>
          </div>
        </footer>
      )}
    </div>
  );
}

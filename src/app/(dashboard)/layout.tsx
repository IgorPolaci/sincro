import { redirect } from "next/navigation";
import { AppHeader } from "@/components/layouts/app-header";
import { SetupRequired } from "@/components/shared/setup-required";
import { isSupabaseConfigured } from "@/lib/env";
import { requireProfile } from "@/lib/auth";
import { normalizeBrandName } from "@/lib/brand";
import { getBusinessUnitContext } from "@/lib/business-units";
import { getMyPermissions } from "@/lib/access";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  if (!isSupabaseConfigured()) return <SetupRequired />;
  const [profile, unitContext, permissions] = await Promise.all([
    requireProfile(),
    getBusinessUnitContext(),
    getMyPermissions(),
  ]);
  if (profile.must_change_password) redirect("/alterar-senha");
  if (!unitContext.hasSelection) redirect("/selecionar-negocio");
  const organization = profile.organizations as unknown as { name: string } | null;
  const currentUnit = unitContext.current
    ? {
        ...unitContext.current,
        name:
          unitContext.current.type === "TECHNICAL_ASSISTANCE" &&
          (unitContext.current.name === "Assistência Técnica" || /sincro/i.test(unitContext.current.name))
            ? normalizeBrandName(undefined)
            : normalizeBrandName(unitContext.current.name, unitContext.current.name),
      }
    : null;
  return (
    <div className="dashboard-shell min-h-screen">
      <AppHeader
        name={profile.name}
        organization={normalizeBrandName(organization?.name)}
        currentUnit={currentUnit}
        permissions={permissions}
      />
      <main className="dashboard-main mx-auto max-w-[1180px] space-y-6 px-4 py-8 sm:px-6 lg:px-8 print:max-w-none print:p-0">
        {children}
      </main>
    </div>
  );
}

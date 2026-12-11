import { redirect } from "next/navigation";
import { getMyPermissionSet, hasOrgPermission, isOrgAdmin } from "@/lib/access";
import { requireProfile } from "@/lib/auth";
import { getBusinessUnitContext, type BusinessUnit } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { getUnitBrand } from "@/lib/unit-brand";
import { BusinessSelector } from "./business-selector";

export const metadata = { title: "Selecionar negócio" };

async function getUnitStatus(unit: BusinessUnit) {
  const assistance = unit.type === "TECHNICAL_ASSISTANCE";
  const permissions = await getMyPermissionSet(unit.id);
  if (!permissions.has(assistance ? "service_order.view" : "delivery.view")) return null;

  const supabase = await createClient();
  if (assistance) {
    const { count, error } = await supabase.from("service_orders")
      .select("service_order_statuses!inner(code)", { count: "exact", head: true })
      .eq("business_unit_id", unit.id)
      .not("service_order_statuses.code", "in", '("FECHADO","CANCELADO","ESTORNADO")');
    if (error || count == null) return null;
    return `Unidade Principal · ${count} ${count === 1 ? "ordem ativa" : "ordens ativas"}`;
  }

  const { data, error } = await supabase.from("delivery_settings")
    .select("is_open").eq("business_unit_id", unit.id).maybeSingle();
  if (error || typeof data?.is_open !== "boolean") return null;
  return `Plataforma · ${data.is_open ? "Operação online ativa" : "Pedidos pausados"}`;
}

async function getAvatar(profileId: string): Promise<string | null> {
  try {
    const { data } = await (await createClient()).from("profiles")
      .select("avatar_url").eq("id", profileId).maybeSingle();
    return data?.avatar_url ?? null;
  } catch {
    return null;
  }
}

export default async function SelectBusinessPage({
  searchParams,
}: {
  searchParams?: Promise<{ motivo?: string; acesso?: string }>;
}) {
  const [profile, unitContext, admin, canManageUsers, params] = await Promise.all([
    requireProfile(),
    getBusinessUnitContext(),
    isOrgAdmin(),
    hasOrgPermission("user.manage"),
    searchParams ?? Promise.resolve({ motivo: undefined, acesso: undefined }),
  ]);

  if (profile.must_change_password) redirect("/alterar-senha");

  const canManageOrgUsers = admin && canManageUsers;
  const { units, hadRevokedSelection } = unitContext;
  const accessDenied = params.acesso === "negado";
  const unitRevoked = params.motivo === "unidade-revogada" || hadRevokedSelection;
  if (!canManageOrgUsers && units.length === 1 && !unitRevoked && !accessDenied) {
    redirect("/dashboard");
  }

  const orderedUnits = [...units].sort((a, b) => Number(a.type === "STORE_DELIVERY") - Number(b.type === "STORE_DELIVERY"));
  const [avatarUrl, choices] = await Promise.all([
    getAvatar(profile.id),
    Promise.all(orderedUnits.map(async (unit) => {
      const [brand, status] = await Promise.all([getUnitBrand(unit), getUnitStatus(unit)]);
      return { unit, brand, status };
    })),
  ]);

  return (
    <BusinessSelector
      name={profile.name}
      avatarUrl={avatarUrl}
      choices={choices}
      canManageOrgUsers={canManageOrgUsers}
      accessDenied={accessDenied}
      unitRevoked={unitRevoked}
    />
  );
}

import "server-only";

import type { BusinessUnit } from "@/lib/business-units";
import { isPermission, type Permission, type PermissionOverrideInput } from "@/lib/permission-catalog";
import { createClient } from "@/lib/supabase/server";

export type OrganizationUserSummary = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  active: boolean;
  deletedAt: string | null;
  mustChangePassword: boolean;
  createdAt: string;
  roleCode: string;
  roleLabel: string;
  unitIds: string[];
  hasAllUnits: boolean;
  lastSignInAt: string | null;
};

export type OrganizationUserDetail = OrganizationUserSummary & {
  overrides: PermissionOverrideInput[];
};

const ROLE_DISPLAY_FALLBACK: Record<string, string> = {
  ADMIN: "Administrador",
  ATENDENTE: "Atendente",
  TECNICO: "Técnico",
};

type RawProfileRow = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  active: boolean;
  deleted_at: string | null;
  must_change_password: boolean;
  created_at: string;
  user_roles: Array<{
    roles: {
      name: string;
      description: string | null;
      is_system_role: boolean;
    } | null;
  }> | null;
  profile_business_units: Array<{
    business_unit_id: string;
  }> | null;
};

function mapProfileSummary(
  row: RawProfileRow,
  activeUnitIds: readonly string[],
  lastSignInAt: string | null,
): OrganizationUserSummary {
  const roles = (row.user_roles ?? []).flatMap((entry) => (entry.roles ? [entry.roles] : []));
  const sortedRoles = [...roles].sort(
    (a, b) => Number(b.is_system_role) - Number(a.is_system_role) || a.name.localeCompare(b.name),
  );
  const primaryRole = sortedRoles[0];
  const roleCode = primaryRole?.name ?? "ATENDENTE";
  const roleLabel = ROLE_DISPLAY_FALLBACK[roleCode] ?? primaryRole?.description ?? roleCode;

  const assignedUnitIds = (row.profile_business_units ?? []).map((entry) => entry.business_unit_id);
  const hasAllUnits = assignedUnitIds.length === 0;
  const effectiveUnitIds = hasAllUnits ? [...activeUnitIds] : assignedUnitIds;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    active: row.active,
    deletedAt: row.deleted_at,
    mustChangePassword: row.must_change_password,
    createdAt: row.created_at,
    roleCode,
    roleLabel,
    unitIds: effectiveUnitIds,
    hasAllUnits,
    lastSignInAt,
  };
}

export async function listActiveBusinessUnits(): Promise<BusinessUnit[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("business_units")
    .select("id,code,name,type")
    .eq("active", true)
    .order("name");
  return (data ?? []) as BusinessUnit[];
}

export async function listOrganizationUsers(): Promise<{
  users: OrganizationUserSummary[];
  units: BusinessUnit[];
}> {
  const supabase = await createClient();
  const [{ data: profilesData }, units, lastSignInResult] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id,name,email,phone,active,deleted_at,must_change_password,created_at,user_roles(roles(name,description,is_system_role)),profile_business_units(business_unit_id)",
      )
      .order("name"),
    listActiveBusinessUnits(),
    supabase.functions
      .invoke<{ lastSignInByProfileId?: Record<string, string | null> }>("admin-users", {
        body: { action: "list_last_sign_in" },
      })
      .catch(() => ({ data: null, error: null })),
  ]);

  const activeUnitIds = units.map((unit) => unit.id);
  const lastSignInMap = lastSignInResult.data?.lastSignInByProfileId ?? {};
  const rows = (profilesData ?? []) as unknown as RawProfileRow[];

  return {
    users: rows.map((row) => mapProfileSummary(row, activeUnitIds, lastSignInMap[row.id] ?? null)),
    units,
  };
}

export async function getOrganizationUserById(profileId: string): Promise<{
  user: OrganizationUserDetail | null;
  units: BusinessUnit[];
}> {
  const supabase = await createClient();
  const [{ data: profileData }, { data: overrideRows }, units] = await Promise.all([
    supabase
      .from("profiles")
      .select(
        "id,name,email,phone,active,deleted_at,must_change_password,created_at,user_roles(roles(name,description,is_system_role)),profile_business_units(business_unit_id)",
      )
      .eq("id", profileId)
      .maybeSingle(),
    supabase
      .from("user_permission_overrides")
      .select("granted,permissions(code)")
      .eq("profile_id", profileId),
    listActiveBusinessUnits(),
  ]);

  if (!profileData) {
    return { user: null, units };
  }

  const activeUnitIds = units.map((unit) => unit.id);
  const summary = mapProfileSummary(profileData as unknown as RawProfileRow, activeUnitIds, null);
  const rawOverrides = (overrideRows ?? []) as unknown as Array<{
    granted: boolean;
    permissions: { code: string } | null;
  }>;

  const overrides: PermissionOverrideInput[] = [];
  for (const item of rawOverrides) {
    const code = item.permissions?.code;
    if (typeof code === "string" && isPermission(code)) {
      overrides.push({ code: code as Permission, granted: item.granted });
    }
  }

  return {
    user: {
      ...summary,
      overrides,
    },
    units,
  };
}

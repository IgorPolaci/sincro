import "server-only";

import {
  computeEffectivePermissions,
  isPermission,
  type BusinessUnitType,
  type Permission,
} from "@/lib/permission-catalog";
import { createClient } from "@/lib/supabase/server";

export interface BusinessUnitOption {
  id: string;
  name: string;
  slug: string;
  type: BusinessUnitType;
  active: boolean;
}

export interface StoreAccessRecord {
  businessUnitId: string;
  businessUnitName: string;
  unitType: BusinessUnitType;
  roleCode: string;
  overrides: Partial<Record<Permission, boolean>>;
  effectivePermissions: Permission[];
}

export interface OrganizationUser {
  id: string;
  authUserId: string;
  name: string;
  email: string;
  phone: string;
  active: boolean;
  deletedAt: string | null;
  mustChangePassword: boolean;
  createdAt: string;
  lastSignInAt: string | null;
  isOrgAdmin: boolean;
  storeAccesses: StoreAccessRecord[];
}

interface RawProfileRow {
  id: string;
  auth_user_id: string;
  name: string;
  email: string;
  phone: string | null;
  active: boolean;
  deleted_at: string | null;
  must_change_password: boolean;
  created_at: string;
}

interface RawUserRoleRow {
  user_id: string;
  role_id: string;
}

interface RawRoleRow {
  id: string;
  name: string;
  is_system_role: boolean;
}

interface RawProfileUnitRow {
  profile_id: string;
  business_unit_id: string;
  role_id: string | null;
}

interface RawUnitOverrideRow {
  profile_id: string;
  business_unit_id: string;
  permission_id: string;
  granted: boolean;
}

interface RawPermissionRow {
  id: string;
  code: string;
}

export async function listActiveBusinessUnits(): Promise<BusinessUnitOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("business_units")
    .select("id,name,slug,type,active")
    .eq("active", true)
    .order("name");

  return (data ?? []) as BusinessUnitOption[];
}

function buildOrganizationUsers(params: {
  profiles: RawProfileRow[];
  units: BusinessUnitOption[];
  roles: RawRoleRow[];
  permissions: RawPermissionRow[];
  userRoles: RawUserRoleRow[];
  unitLinks: RawProfileUnitRow[];
  unitOverrides: RawUnitOverrideRow[];
  lastSignInByProfileId: Record<string, string | null>;
}): OrganizationUser[] {
  const unitById = new Map(params.units.map((unit) => [unit.id, unit]));
  const roleById = new Map(params.roles.map((role) => [role.id, role]));
  const permissionById = new Map<string, Permission>();
  for (const row of params.permissions) {
    if (isPermission(row.code)) {
      permissionById.set(row.id, row.code);
    }
  }

  const adminProfileIds = new Set<string>();
  for (const ur of params.userRoles) {
    const role = roleById.get(ur.role_id);
    if (role?.is_system_role && role.name === "ADMIN") {
      adminProfileIds.add(ur.user_id);
    }
  }

  const overridesByProfileAndUnit = new Map<string, Partial<Record<Permission, boolean>>>();
  for (const ov of params.unitOverrides) {
    const code = permissionById.get(ov.permission_id);
    if (!code) continue;
    const key = `${ov.profile_id}:${ov.business_unit_id}`;
    const current = overridesByProfileAndUnit.get(key) ?? {};
    current[code] = ov.granted;
    overridesByProfileAndUnit.set(key, current);
  }

  const unitLinksByProfile = new Map<string, RawProfileUnitRow[]>();
  for (const link of params.unitLinks) {
    const list = unitLinksByProfile.get(link.profile_id) ?? [];
    list.push(link);
    unitLinksByProfile.set(link.profile_id, list);
  }

  return params.profiles.map((row) => {
    const isOrgAdmin = adminProfileIds.has(row.id);
    const links = unitLinksByProfile.get(row.id) ?? [];

    const storeAccesses: StoreAccessRecord[] = [];
    for (const link of links) {
      const unit = unitById.get(link.business_unit_id);
      if (!unit) continue;
      const roleName = (link.role_id ? roleById.get(link.role_id)?.name : null) ?? "ATENDENTE";
      const overrides = overridesByProfileAndUnit.get(`${row.id}:${unit.id}`) ?? {};
      const overrideList = Object.entries(overrides)
        .filter((entry): entry is [Permission, boolean] => typeof entry[1] === "boolean" && isPermission(entry[0]))
        .map(([code, granted]) => ({ code, granted }));

      const effectivePermissions = computeEffectivePermissions({
        roleCode: roleName,
        unitType: unit.type,
        overrides: overrideList,
        isAdmin: isOrgAdmin,
      });

      storeAccesses.push({
        businessUnitId: unit.id,
        businessUnitName: unit.name,
        unitType: unit.type,
        roleCode: roleName,
        overrides,
        effectivePermissions,
      });
    }

    storeAccesses.sort((a, b) => a.businessUnitName.localeCompare(b.businessUnitName, "pt-BR"));

    return {
      id: row.id,
      authUserId: row.auth_user_id,
      name: row.name,
      email: row.email,
      phone: row.phone ?? "",
      active: row.active,
      deletedAt: row.deleted_at,
      mustChangePassword: row.must_change_password,
      createdAt: row.created_at,
      lastSignInAt: params.lastSignInByProfileId[row.id] ?? null,
      isOrgAdmin,
      storeAccesses,
    };
  });
}

async function fetchLastSignInMap(): Promise<Record<string, string | null>> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase.functions.invoke<{ lastSignInByProfileId?: Record<string, string | null> }>(
      "admin-users",
      { body: { action: "list_last_sign_in" } },
    );
    if (!error && data?.lastSignInByProfileId) {
      return data.lastSignInByProfileId;
    }
  } catch {
    // Fallback silencioso caso a Edge Function ainda não esteja implantada.
  }
  return {};
}

export async function listOrganizationUsers(): Promise<{
  users: OrganizationUser[];
  units: BusinessUnitOption[];
}> {
  const supabase = await createClient();
  const [
    units,
    profilesResult,
    rolesResult,
    permissionsResult,
    userRolesResult,
    unitLinksResult,
    unitOverridesResult,
    lastSignInByProfileId,
  ] = await Promise.all([
    listActiveBusinessUnits(),
    supabase
      .from("profiles")
      .select("id,auth_user_id,name,email,phone,active,deleted_at,must_change_password,created_at")
      .order("created_at", { ascending: false }),
    supabase.from("roles").select("id,name,is_system_role"),
    supabase.from("permissions").select("id,code"),
    supabase.from("user_roles").select("user_id,role_id"),
    supabase.from("profile_business_units").select("profile_id,business_unit_id,role_id"),
    supabase
      .from("profile_business_unit_permission_overrides")
      .select("profile_id,business_unit_id,permission_id,granted"),
    fetchLastSignInMap(),
  ]);

  const users = buildOrganizationUsers({
    profiles: (profilesResult.data ?? []) as RawProfileRow[],
    units,
    roles: (rolesResult.data ?? []) as RawRoleRow[],
    permissions: (permissionsResult.data ?? []) as RawPermissionRow[],
    userRoles: (userRolesResult.data ?? []) as RawUserRoleRow[],
    unitLinks: (unitLinksResult.data ?? []) as RawProfileUnitRow[],
    unitOverrides: (unitOverridesResult.data ?? []) as RawUnitOverrideRow[],
    lastSignInByProfileId,
  });

  return { users, units };
}

export async function getOrganizationUserById(profileId: string): Promise<{
  user: OrganizationUser | null;
  units: BusinessUnitOption[];
}> {
  const supabase = await createClient();
  const [
    units,
    profileResult,
    rolesResult,
    permissionsResult,
    userRolesResult,
    unitLinksResult,
    unitOverridesResult,
    lastSignInByProfileId,
  ] = await Promise.all([
    listActiveBusinessUnits(),
    supabase
      .from("profiles")
      .select("id,auth_user_id,name,email,phone,active,deleted_at,must_change_password,created_at")
      .eq("id", profileId)
      .maybeSingle(),
    supabase.from("roles").select("id,name,is_system_role"),
    supabase.from("permissions").select("id,code"),
    supabase.from("user_roles").select("user_id,role_id").eq("user_id", profileId),
    supabase
      .from("profile_business_units")
      .select("profile_id,business_unit_id,role_id")
      .eq("profile_id", profileId),
    supabase
      .from("profile_business_unit_permission_overrides")
      .select("profile_id,business_unit_id,permission_id,granted")
      .eq("profile_id", profileId),
    fetchLastSignInMap(),
  ]);

  if (!profileResult.data) {
    return { user: null, units };
  }

  const [user] = buildOrganizationUsers({
    profiles: [profileResult.data as RawProfileRow],
    units,
    roles: (rolesResult.data ?? []) as RawRoleRow[],
    permissions: (permissionsResult.data ?? []) as RawPermissionRow[],
    userRoles: (userRolesResult.data ?? []) as RawUserRoleRow[],
    unitLinks: (unitLinksResult.data ?? []) as RawProfileUnitRow[],
    unitOverrides: (unitOverridesResult.data ?? []) as RawUnitOverrideRow[],
    lastSignInByProfileId,
  });

  return { user: user ?? null, units };
}

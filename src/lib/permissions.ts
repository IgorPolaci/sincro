import "server-only";

import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import {
  ADMIN_ONLY_PERMISSIONS,
  OPERATIONAL_ROLE_CODES,
  OPERATIONAL_ROLE_LABELS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SYSTEM_ROLE_CODES,
  computeEffectivePermissions,
  getAvailableRolesForUnit,
  getDefaultPermissionsForStoreRole,
  isPermission,
  isPermissionApplicableToUnit,
  permissions,
  type AnyOperationalRoleCode,
  type BusinessUnitType,
  type OperationalRoleCode,
  type Permission,
  type PermissionOverrideInput,
  type SystemRoleCode,
} from "@/lib/permission-catalog";

export {
  ADMIN_ONLY_PERMISSIONS,
  OPERATIONAL_ROLE_CODES,
  OPERATIONAL_ROLE_LABELS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SYSTEM_ROLE_CODES,
  computeEffectivePermissions,
  getAvailableRolesForUnit,
  getDefaultPermissionsForStoreRole,
  isPermission,
  isPermissionApplicableToUnit,
  permissions,
  type AnyOperationalRoleCode,
  type BusinessUnitType,
  type OperationalRoleCode,
  type Permission,
  type PermissionOverrideInput,
  type SystemRoleCode,
};

export type PermissionContext = { organizationId?: string | null; businessUnitId?: string | null };

/**
 * Aplicar esta verificação antes da mutation; RLS continua a proteger a operação
 * no banco. O id da organização não é aceito do navegador.
 */
export async function can(context: PermissionContext, permission: Permission): Promise<boolean> {
  const supabase = await createClient();

  if (permission === "user.manage" || permission === "settings.manage") {
    const { data, error } = await supabase.rpc("has_permission", { requested: permission });
    return !error && data === true;
  }

  const unitId = context.businessUnitId ?? (await getBusinessUnitContext()).current?.id ?? null;
  if (!unitId) {
    return false;
  }

  const { data, error } = await supabase.rpc("has_permission", {
    requested: permission,
    p_business_unit_id: unitId,
  });
  return !error && data === true;
}

export async function requirePermission(context: PermissionContext, permission: Permission): Promise<void> {
  if (!(await can(context, permission))) throw new Error("FORBIDDEN");
}

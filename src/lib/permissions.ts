import "server-only";

import { createClient } from "@/lib/supabase/server";
import {
  ADMIN_ONLY_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SYSTEM_ROLE_CODES,
  computeEffectivePermissions,
  isPermission,
  permissions,
  type Permission,
  type PermissionOverrideInput,
  type SystemRoleCode,
} from "@/lib/permission-catalog";

export {
  ADMIN_ONLY_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SYSTEM_ROLE_CODES,
  computeEffectivePermissions,
  isPermission,
  permissions,
  type Permission,
  type PermissionOverrideInput,
  type SystemRoleCode,
};

export type PermissionContext = { organizationId?: string | null; businessUnitId?: string | null };

/**
 * Aplicar esta verificação antes da mutation; RLS continua a proteger a operação
 * no banco. O id da organização não é aceito do navegador.
 */
export async function can(_context: PermissionContext, permission: Permission): Promise<boolean> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("has_permission", { requested: permission });
  return !error && data === true;
}

export async function requirePermission(context: PermissionContext, permission: Permission): Promise<void> {
  if (!(await can(context, permission))) throw new Error("FORBIDDEN");
}

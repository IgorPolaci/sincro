import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { getBusinessUnitContext, type BusinessUnit } from "@/lib/business-units";
import { isPermission, type Permission } from "@/lib/permission-catalog";
import {
  getFirstAllowedRoute,
  hasDashboardWidgetsAccess,
  hasPermissionRequirement,
  type PermissionRequirement,
} from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";

/** Carrega as permissões efetivas do usuário autenticado na unidade informada (ou ativa). */
export const getMyPermissions = cache(async (businessUnitId?: string | null): Promise<Permission[]> => {
  const resolvedUnitId =
    businessUnitId !== undefined
      ? businessUnitId
      : (await getBusinessUnitContext()).current?.id ?? null;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_permissions", {
    p_business_unit_id: resolvedUnitId,
  });
  if (error || !Array.isArray(data)) {
    return [];
  }
  return data.filter((code): code is Permission => typeof code === "string" && isPermission(code));
});

export const getMyPermissionSet = cache(async (businessUnitId?: string | null): Promise<ReadonlySet<Permission>> => {
  return new Set(await getMyPermissions(businessUnitId));
});

export const isOrgAdmin = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_org_admin");
  return !error && data === true;
});

export const hasOrgPermission = cache(async (permission: Permission): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("has_permission", { requested: permission });
  return !error && data === true;
});

export async function hasAccess(
  requirement: PermissionRequirement,
  options?: { businessUnitId?: string | null; unitType?: BusinessUnit["type"] },
): Promise<boolean> {
  if (options?.unitType) {
    const { current } = await getBusinessUnitContext();
    if (!current || current.type !== options.unitType) {
      return false;
    }
  }
  const granted = await getMyPermissionSet(options?.businessUnitId);
  return hasPermissionRequirement(granted, requirement);
}

export async function requireAccess(
  requirement: PermissionRequirement,
  options?: { unitType?: BusinessUnit["type"] },
): Promise<void> {
  const { current, hadRevokedSelection } = await getBusinessUnitContext();
  if (!current) {
    redirect(hadRevokedSelection ? "/selecionar-negocio?motivo=unidade-revogada" : "/selecionar-negocio");
  }

  const granted = await getMyPermissionSet(current.id);
  const typeMismatch = Boolean(options?.unitType && current.type !== options.unitType);
  if (!typeMismatch && hasPermissionRequirement(granted, requirement)) {
    return;
  }

  if (hasDashboardWidgetsAccess(current.type, granted)) {
    redirect("/dashboard?acesso=negado");
  }

  const firstAllowed = getFirstAllowedRoute(current.type, granted);
  if (firstAllowed) {
    redirect(`${firstAllowed}?acesso=negado`);
  }

  redirect("/selecionar-negocio?acesso=negado");
}

export async function requireAdminAccess(): Promise<void> {
  const [admin, canManageUsers] = await Promise.all([isOrgAdmin(), hasOrgPermission("user.manage")]);
  if (!admin || !canManageUsers) {
    redirect("/selecionar-negocio?acesso=negado");
  }
}

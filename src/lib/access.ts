import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";
import { isPermission, type Permission } from "@/lib/permission-catalog";
import { hasPermissionRequirement, type PermissionRequirement } from "@/lib/route-access";
import { createClient } from "@/lib/supabase/server";

/** Carrega as permissões efetivas do usuário autenticado uma vez por requisição. */
export const getMyPermissions = cache(async (): Promise<Permission[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_permissions");
  if (error || !Array.isArray(data)) {
    return [];
  }
  return data.filter((code): code is Permission => typeof code === "string" && isPermission(code));
});

export const getMyPermissionSet = cache(async (): Promise<ReadonlySet<Permission>> => {
  return new Set(await getMyPermissions());
});

export const isOrgAdmin = cache(async (): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("is_org_admin");
  return !error && data === true;
});

export async function hasAccess(requirement: PermissionRequirement): Promise<boolean> {
  const granted = await getMyPermissionSet();
  return hasPermissionRequirement(granted, requirement);
}

export async function requireAccess(requirement: PermissionRequirement): Promise<void> {
  if (!(await hasAccess(requirement))) {
    redirect("/dashboard?acesso=negado");
  }
}

export async function requireAdminAccess(): Promise<void> {
  const [admin, canManageUsers] = await Promise.all([isOrgAdmin(), hasAccess("user.manage")]);
  if (!admin || !canManageUsers) {
    redirect("/dashboard?acesso=negado");
  }
}

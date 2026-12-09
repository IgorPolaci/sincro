"use server";

import { revalidatePath } from "next/cache";
import { hasOrgPermission, isOrgAdmin } from "@/lib/access";
import { getSessionProfile } from "@/lib/auth";
import type { Json } from "@/lib/supabase/database.types";
import { createClient } from "@/lib/supabase/server";
import {
  archiveUserSchema,
  changePasswordSchema,
  createUserSchema,
  toggleUserStatusSchema,
  updateUserSchema,
  type ChangePasswordInput,
  type CreateUserInput,
  type StoreAccessInput,
  type UpdateUserInput,
} from "./schema";

export type UserActionResult = { ok: true; profileId?: string } | { ok: false; error: string };

async function ensureAdminActor(): Promise<{ profileId: string; organizationId: string } | { error: string }> {
  const [profile, admin, canManage] = await Promise.all([
    getSessionProfile(),
    isOrgAdmin(),
    hasOrgPermission("user.manage"),
  ]);

  if (!profile?.active || profile.deleted_at || !admin || !canManage) {
    return { error: "Acesso negado. Apenas administradores autorizados podem gerenciar usuários." };
  }

  return { profileId: profile.id, organizationId: profile.organization_id };
}

async function readEdgeFunctionError(error: unknown, fallback: string): Promise<string> {
  if (error && typeof error === "object" && "context" in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const body = (await context.clone().json()) as { error?: unknown };
        if (typeof body.error === "string" && body.error.trim()) {
          return body.error;
        }
      } catch {
        // Ignora erro de parse e usa fallback seguro.
      }
    }
  }
  return fallback;
}

function mapRpcErrorMessage(message: string | undefined, fallback: string): string {
  const normalized = (message ?? "").toLowerCase();
  if (normalized.includes("próprio usuário") || normalized.includes("próprio perfil")) {
    return "Você não pode inativar, arquivar ou rebaixar a própria conta.";
  }
  if (normalized.includes("administrador ativo")) {
    return "A organização precisa manter ao menos um administrador ativo.";
  }
  if (normalized.includes("ambiente operacional")) {
    return "Há uma loja selecionada que não pertence à organização ou está inativa.";
  }
  if (normalized.includes("técnico é exclusivo")) {
    return "O perfil Técnico é exclusivo da Assistência Técnica.";
  }
  if (normalized.includes("já existe um usuário")) {
    return "Já existe um usuário cadastrado com este e-mail.";
  }
  if (normalized.includes("acesso negado")) {
    return "Acesso negado.";
  }
  if (normalized.includes("não encontrado")) {
    return "Usuário não encontrado na organização.";
  }
  return fallback;
}

function revalidateUsersRoutes(profileId?: string): void {
  revalidatePath("/", "layout");
  revalidatePath("/selecionar-negocio");
  revalidatePath("/admin/usuarios");
  if (profileId) {
    revalidatePath(`/admin/usuarios/${profileId}`);
  }
}

async function validateStoreAccessesForOrg(
  storeAccesses: readonly StoreAccessInput[],
): Promise<string | null> {
  if (storeAccesses.length === 0) return null;

  const supabase = await createClient();
  const { data: units, error } = await supabase
    .from("business_units")
    .select("id,type,active")
    .eq("active", true);

  if (error || !units) {
    return "Não foi possível validar os negócios da organização.";
  }

  const unitTypeById = new Map(units.map((unit) => [unit.id, unit.type]));
  for (const access of storeAccesses) {
    const unitType = unitTypeById.get(access.businessUnitId);
    if (!unitType) {
      return "Há uma loja selecionada inválida ou inativa nesta organização.";
    }
    if (access.roleCode === "TECNICO" && unitType !== "TECHNICAL_ASSISTANCE") {
      return "O perfil Técnico é exclusivo da Assistência Técnica.";
    }
  }

  return null;
}

function toStoreAccessJson(storeAccesses: readonly StoreAccessInput[]): Json {
  return storeAccesses.map((access) => ({
    business_unit_id: access.businessUnitId,
    role_code: access.roleCode,
    overrides: access.overrides,
  })) as unknown as Json;
}

export async function createUserAction(input: CreateUserInput): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados do usuário inválidos." };
  }

  const unitError = await validateStoreAccessesForOrg(parsed.data.storeAccesses);
  if (unitError) {
    return { ok: false, error: unitError };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke<{ profileId?: string; error?: string }>("admin-users", {
    body: {
      action: "create",
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
      isOrgAdmin: parsed.data.isOrgAdmin,
      storeAccesses: parsed.data.storeAccesses,
      password: parsed.data.password,
      mustChangePassword: parsed.data.mustChangePassword,
    },
  });

  if (error || data?.error || !data?.profileId) {
    return {
      ok: false,
      error: data?.error ?? (await readEdgeFunctionError(error, "Não foi possível cadastrar o usuário.")),
    };
  }

  revalidateUsersRoutes(data.profileId);
  return { ok: true, profileId: data.profileId };
}

export async function updateUserAction(input: UpdateUserInput): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = updateUserSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados do usuário inválidos." };
  }

  const unitError = await validateStoreAccessesForOrg(parsed.data.storeAccesses);
  if (unitError) {
    return { ok: false, error: unitError };
  }

  const supabase = await createClient();
  const { data: currentProfile, error: fetchError } = await supabase
    .from("profiles")
    .select("id,email")
    .eq("id", parsed.data.profileId)
    .maybeSingle();

  if (fetchError || !currentProfile) {
    return { ok: false, error: "Usuário não encontrado na organização." };
  }

  const previousEmail = currentProfile.email.toLowerCase();
  const nextEmail = parsed.data.email.toLowerCase();
  let emailUpdated = false;

  if (previousEmail !== nextEmail) {
    const { data: emailData, error: emailError } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>(
      "admin-users",
      {
        body: {
          action: "update_email",
          profileId: parsed.data.profileId,
          email: nextEmail,
        },
      },
    );

    if (emailError || emailData?.error) {
      return {
        ok: false,
        error: emailData?.error ?? (await readEdgeFunctionError(emailError, "Não foi possível atualizar o e-mail.")),
      };
    }
    emailUpdated = true;
  }

  const { error: rpcError } = await supabase.rpc("admin_update_profile_v2", {
    p_profile_id: parsed.data.profileId,
    p_name: parsed.data.name,
    p_phone: parsed.data.phone ?? "",
    p_is_org_admin: parsed.data.isOrgAdmin,
    p_store_accesses: toStoreAccessJson(parsed.data.storeAccesses),
  });

  if (rpcError) {
    let compensationNote = "";
    if (emailUpdated) {
      const { data: rollbackData, error: rollbackError } = await supabase.functions.invoke<{
        ok?: boolean;
        error?: string;
      }>("admin-users", {
        body: {
          action: "update_email",
          profileId: parsed.data.profileId,
          email: previousEmail,
        },
      });
      compensationNote =
        !rollbackError && !rollbackData?.error
          ? " O e-mail anterior foi restaurado automaticamente."
          : " Atenção: o e-mail foi alterado antes da falha e não pôde ser revertido automaticamente.";
    }

    return {
      ok: false,
      error: `${mapRpcErrorMessage(rpcError.message, "Não foi possível salvar os dados e acessos do usuário.")}${compensationNote}`,
    };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

export async function changeUserPasswordAction(input: ChangePasswordInput): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados da senha inválidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>("admin-users", {
    body: {
      action: "set_password",
      profileId: parsed.data.profileId,
      password: parsed.data.password,
      mustChangePassword: parsed.data.mustChangePassword,
    },
  });

  if (error || data?.error) {
    return {
      ok: false,
      error: data?.error ?? (await readEdgeFunctionError(error, "Não foi possível redefinir a senha.")),
    };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

export async function setUserActiveAction(profileId: string, active: boolean): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = toggleUserStatusSchema.safeParse({ profileId, active });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Parâmetros inválidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>("admin-users", {
    body: {
      action: "set_active",
      profileId: parsed.data.profileId,
      active: parsed.data.active,
    },
  });

  if (error || data?.error) {
    return {
      ok: false,
      error: data?.error ?? (await readEdgeFunctionError(error, "Não foi possível atualizar o status da conta.")),
    };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

export async function archiveUserAction(profileId: string, archived: boolean): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = archiveUserSchema.safeParse({ profileId, archived });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Parâmetros inválidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>("admin-users", {
    body: {
      action: parsed.data.archived ? "archive" : "restore",
      profileId: parsed.data.profileId,
    },
  });

  if (error || data?.error) {
    return {
      ok: false,
      error: data?.error ?? (await readEdgeFunctionError(error, "Não foi possível alterar o arquivamento da conta.")),
    };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

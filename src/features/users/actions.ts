"use server";

import { revalidatePath } from "next/cache";
import { hasAccess, isOrgAdmin } from "@/lib/access";
import { getSessionProfile } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import {
  archiveUserSchema,
  changePasswordSchema,
  createUserSchema,
  toggleUserStatusSchema,
  updateUserSchema,
  type ChangePasswordInput,
  type CreateUserInput,
  type UpdateUserInput,
} from "./schema";

export type UserActionResult = { ok: true; profileId?: string } | { ok: false; error: string };

async function ensureAdminActor(): Promise<{ profileId: string } | { error: string }> {
  const [profile, admin, canManage] = await Promise.all([
    getSessionProfile(),
    isOrgAdmin(),
    hasAccess("user.manage"),
  ]);

  if (!profile?.active || profile.deleted_at || !admin || !canManage) {
    return { error: "Acesso negado. Apenas administradores podem gerenciar usuários." };
  }

  return { profileId: profile.id };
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
    return "Selecione ao menos um ambiente operacional válido.";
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
  revalidatePath("/configuracoes/usuarios");
  if (profileId) {
    revalidatePath(`/configuracoes/usuarios/${profileId}`);
  }
}

export async function createUserAction(input: CreateUserInput): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = createUserSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados do usuário inválidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke<{ profileId?: string; error?: string }>("admin-users", {
    body: {
      action: "create",
      name: parsed.data.name,
      email: parsed.data.email,
      phone: parsed.data.phone || null,
      roleCode: parsed.data.roleCode,
      unitIds: parsed.data.unitIds,
      overrides: parsed.data.overrides,
      password: parsed.data.password,
      mustChangePassword: parsed.data.mustChangePassword,
    },
  });

  if (error) {
    return { ok: false, error: await readEdgeFunctionError(error, "Não foi possível cadastrar o usuário.") };
  }
  if (data?.error) {
    return { ok: false, error: data.error };
  }

  revalidateUsersRoutes(data?.profileId);
  return { ok: true, profileId: data?.profileId };
}

export async function updateUserAction(input: UpdateUserInput): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = updateUserSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Dados do usuário inválidos." };
  }

  const supabase = await createClient();
  const { data: currentProfile } = await supabase
    .from("profiles")
    .select("email,deleted_at")
    .eq("id", parsed.data.profileId)
    .maybeSingle();

  if (!currentProfile || currentProfile.deleted_at) {
    return { ok: false, error: "Usuário não encontrado ou arquivado." };
  }

  if (currentProfile.email.toLowerCase() !== parsed.data.email) {
    const { data: emailData, error: emailError } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>(
      "admin-users",
      {
        body: {
          action: "update_email",
          profileId: parsed.data.profileId,
          email: parsed.data.email,
        },
      },
    );

    if (emailError) {
      return { ok: false, error: await readEdgeFunctionError(emailError, "Não foi possível atualizar o e-mail.") };
    }
    if (emailData?.error) {
      return { ok: false, error: emailData.error };
    }
  }

  const { error: rpcError } = await supabase.rpc("admin_update_profile", {
    p_profile_id: parsed.data.profileId,
    p_name: parsed.data.name,
    p_phone: parsed.data.phone || null,
    p_role_code: parsed.data.roleCode,
    p_unit_ids: parsed.data.unitIds,
    p_overrides: parsed.data.overrides,
  });

  if (rpcError) {
    return { ok: false, error: mapRpcErrorMessage(rpcError.message, "Não foi possível salvar as alterações.") };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

export async function changeUserPasswordAction(input: ChangePasswordInput): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = changePasswordSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Senha inválida." };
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

  if (error) {
    return { ok: false, error: await readEdgeFunctionError(error, "Não foi possível alterar a senha.") };
  }
  if (data?.error) {
    return { ok: false, error: data.error };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

export async function setUserActiveAction(profileId: string, active: boolean): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = toggleUserStatusSchema.safeParse({ profileId, active });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Requisição inválida." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>("admin-users", {
    body: {
      action: "set_active",
      profileId: parsed.data.profileId,
      active: parsed.data.active,
    },
  });

  if (error) {
    return { ok: false, error: await readEdgeFunctionError(error, "Não foi possível alterar o status do usuário.") };
  }
  if (data?.error) {
    return { ok: false, error: data.error };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

export async function archiveUserAction(profileId: string, archived: boolean): Promise<UserActionResult> {
  const actor = await ensureAdminActor();
  if ("error" in actor) return { ok: false, error: actor.error };

  const parsed = archiveUserSchema.safeParse({ profileId, archived });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Requisição inválida." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.functions.invoke<{ ok?: boolean; error?: string }>("admin-users", {
    body: {
      action: parsed.data.archived ? "archive" : "restore",
      profileId: parsed.data.profileId,
    },
  });

  if (error) {
    return {
      ok: false,
      error: await readEdgeFunctionError(
        error,
        parsed.data.archived ? "Não foi possível arquivar o usuário." : "Não foi possível restaurar o usuário.",
      ),
    };
  }
  if (data?.error) {
    return { ok: false, error: data.error };
  }

  revalidateUsersRoutes(parsed.data.profileId);
  return { ok: true, profileId: parsed.data.profileId };
}

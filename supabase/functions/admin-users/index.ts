/**
 * Supabase Edge Function: admin-users
 *
 * Única camada onde `SUPABASE_SERVICE_ROLE_KEY` existe para administrar contas no Supabase Auth.
 * Fluxo obrigatório:
 * 1. Valida o JWT do chamador (`verify_jwt = true` + `callerClient.auth.getUser()`).
 * 2. Confirma com o cliente do chamador que ele é administrador (`is_org_admin`) com `user.manage`.
 * 3. Executa operações de Auth via `adminClient` e toda escrita no banco via RPCs com o JWT do chamador.
 */

import { createClient } from "npm:@supabase/supabase-js@2";
import { z } from "npm:zod@4";

const passwordSchema = z
  .string()
  .min(10, "A senha deve ter ao menos 10 caracteres.")
  .max(128, "A senha excede o limite permitido.")
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    message: "A senha deve conter letras e números.",
  });

const storeRoleSchema = z.enum(["GERENTE", "ATENDENTE", "TECNICO", "VENDEDOR", "ESTOQUISTA", "FINANCEIRO"]);
const overridesSchema = z.record(z.string(), z.boolean()).default({});
const storeAccessSchema = z.object({
  businessUnitId: z.uuid(),
  roleCode: storeRoleSchema,
  overrides: overridesSchema,
});

const payloadSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().toLowerCase().pipe(z.email()),
    phone: z.string().trim().max(40).optional().nullable(),
    isOrgAdmin: z.boolean().default(false),
    storeAccesses: z.array(storeAccessSchema).default([]),
    password: passwordSchema,
    mustChangePassword: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("update_email"),
    profileId: z.uuid(),
    email: z.string().trim().toLowerCase().pipe(z.email()),
  }),
  z.object({
    action: z.literal("set_password"),
    profileId: z.uuid(),
    password: passwordSchema,
    mustChangePassword: z.boolean().default(true),
  }),
  z.object({
    action: z.literal("set_active"),
    profileId: z.uuid(),
    active: z.boolean(),
  }),
  z.object({
    action: z.literal("archive"),
    profileId: z.uuid(),
  }),
  z.object({
    action: z.literal("restore"),
    profileId: z.uuid(),
  }),
  z.object({
    action: z.literal("list_last_sign_in"),
  }),
]);

const BAN_INACTIVE_DURATION = "876000h";

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function mapFriendlyError(message: string | undefined, fallback: string): string {
  const normalized = (message ?? "").toLowerCase();
  if (normalized.includes("already been registered") || normalized.includes("already exists") || normalized.includes("duplicate")) {
    return "Já existe um usuário cadastrado com este e-mail.";
  }
  if (normalized.includes("próprio usuário") || normalized.includes("próprio perfil")) {
    return "Você não pode inativar, arquivar ou rebaixar a própria conta.";
  }
  if (normalized.includes("administrador ativo")) {
    return "A organização precisa manter ao menos um administrador ativo.";
  }
  if (normalized.includes("acesso negado")) {
    return "Acesso negado.";
  }
  if (normalized.includes("não encontrado")) {
    return "Usuário não encontrado na organização.";
  }
  if (normalized.includes("ambiente operacional")) {
    return "Selecione apenas ambientes operacionais válidos da organização.";
  }
  if (normalized.includes("técnico é exclusivo")) {
    return "O perfil Técnico é exclusivo da Assistência Técnica.";
  }
  return fallback;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return jsonResponse({ error: "Configuração do serviço de usuários incompleta." }, 500);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResponse({ error: "Sessão ausente ou inválida." }, 401);
  }

  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await callerClient.auth.getUser();
  if (userError || !userData.user) {
    return jsonResponse({ error: "Sessão expirada ou inválida." }, 401);
  }

  const [{ data: isAdmin, error: adminErr }, { data: canManage, error: permErr }] = await Promise.all([
    callerClient.rpc("is_org_admin"),
    callerClient.rpc("has_permission", { requested: "user.manage" }),
  ]);

  if (adminErr || permErr || isAdmin !== true || canManage !== true) {
    return jsonResponse({ error: "Acesso negado." }, 403);
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return jsonResponse({ error: "Corpo da requisição inválido." }, 400);
  }

  const parsed = payloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse({ error: parsed.error.issues[0]?.message ?? "Dados inválidos." }, 400);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const payload = parsed.data;

  if (payload.action === "list_last_sign_in") {
    const { data: profiles, error: profilesError } = await callerClient
      .from("profiles")
      .select("id,auth_user_id");
    if (profilesError) {
      return jsonResponse({ error: "Não foi possível consultar os usuários da organização." }, 400);
    }

    const authToProfile = new Map<string, string>();
    for (const row of profiles ?? []) {
      if (typeof row.id === "string" && typeof row.auth_user_id === "string") {
        authToProfile.set(row.auth_user_id, row.id);
      }
    }

    const lastSignInByProfileId: Record<string, string | null> = {};
    let page = 1;
    const perPage = 1000;

    while (page <= 10) {
      const { data: listed, error: listError } = await adminClient.auth.admin.listUsers({ page, perPage });
      if (listError) {
        return jsonResponse({ error: "Não foi possível consultar o último acesso." }, 500);
      }

      for (const authUser of listed.users) {
        const profileId = authToProfile.get(authUser.id);
        if (profileId) {
          lastSignInByProfileId[profileId] = authUser.last_sign_in_at ?? null;
        }
      }

      if (listed.users.length < perPage) {
        break;
      }
      page += 1;
    }

    return jsonResponse({ lastSignInByProfileId });
  }

  if (payload.action === "create") {
    const { data: createdAuth, error: createAuthError } = await adminClient.auth.admin.createUser({
      email: payload.email,
      password: payload.password,
      email_confirm: true,
    });

    if (createAuthError || !createdAuth.user) {
      return jsonResponse(
        { error: mapFriendlyError(createAuthError?.message, "Não foi possível criar a conta de acesso.") },
        400,
      );
    }

    const storeAccessPayload = payload.storeAccesses.map((access) => ({
      business_unit_id: access.businessUnitId,
      role_code: access.roleCode,
      overrides: access.overrides,
    }));

    const { data: profileId, error: rpcError } = await callerClient.rpc("admin_create_profile_v2", {
      p_auth_user_id: createdAuth.user.id,
      p_name: payload.name,
      p_email: payload.email,
      p_phone: payload.phone ?? null,
      p_is_org_admin: payload.isOrgAdmin,
      p_store_accesses: storeAccessPayload,
      p_must_change: payload.mustChangePassword,
    });

    if (rpcError || typeof profileId !== "string") {
      // Única exclusão permitida: reverter usuário recém-criado sem histórico se a criação do perfil falhar.
      await adminClient.auth.admin.deleteUser(createdAuth.user.id);
      return jsonResponse(
        { error: mapFriendlyError(rpcError?.message, "Não foi possível registrar o perfil do usuário.") },
        400,
      );
    }

    return jsonResponse({ profileId });
  }

  // Demais ações operam sobre um perfil existente da mesma organização (garantido por RLS via callerClient)
  const { data: targetProfile, error: targetError } = await callerClient
    .from("profiles")
    .select("id,auth_user_id,email,active,deleted_at")
    .eq("id", payload.profileId)
    .maybeSingle();

  if (targetError || !targetProfile) {
    return jsonResponse({ error: "Usuário não encontrado na organização." }, 404);
  }

  if (payload.action === "update_email") {
    if (targetProfile.deleted_at) {
      return jsonResponse({ error: "Restaure o usuário antes de alterar o e-mail." }, 400);
    }
    if (targetProfile.email.toLowerCase() === payload.email) {
      return jsonResponse({ ok: true });
    }

    const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(targetProfile.auth_user_id, {
      email: payload.email,
      email_confirm: true,
    });
    if (authUpdateError) {
      return jsonResponse(
        { error: mapFriendlyError(authUpdateError.message, "Não foi possível atualizar o e-mail de acesso.") },
        400,
      );
    }

    const { error: rpcError } = await callerClient.rpc("admin_update_profile_email", {
      p_profile_id: targetProfile.id,
      p_email: payload.email,
    });
    if (rpcError) {
      await adminClient.auth.admin.updateUserById(targetProfile.auth_user_id, {
        email: targetProfile.email,
        email_confirm: true,
      });
      return jsonResponse(
        { error: mapFriendlyError(rpcError.message, "Não foi possível sincronizar o e-mail do perfil.") },
        400,
      );
    }

    return jsonResponse({ ok: true });
  }

  if (payload.action === "set_password") {
    if (targetProfile.deleted_at) {
      return jsonResponse({ error: "Restaure o usuário antes de redefinir a senha." }, 400);
    }

    const { error: authPwdError } = await adminClient.auth.admin.updateUserById(targetProfile.auth_user_id, {
      password: payload.password,
    });
    if (authPwdError) {
      return jsonResponse(
        { error: mapFriendlyError(authPwdError.message, "Não foi possível atualizar a senha.") },
        400,
      );
    }

    const { error: rpcError } = await callerClient.rpc("admin_mark_password_reset", {
      p_profile_id: targetProfile.id,
      p_must_change: payload.mustChangePassword,
    });
    if (rpcError) {
      return jsonResponse(
        { error: mapFriendlyError(rpcError.message, "Senha atualizada, mas não foi possível registrar o estado no perfil.") },
        400,
      );
    }

    return jsonResponse({ ok: true });
  }

  if (payload.action === "set_active") {
    const { error: rpcError } = await callerClient.rpc("admin_set_profile_status", {
      p_profile_id: targetProfile.id,
      p_active: payload.active,
    });
    if (rpcError) {
      return jsonResponse(
        { error: mapFriendlyError(rpcError.message, "Não foi possível alterar o status do usuário.") },
        400,
      );
    }

    const { error: banError } = await adminClient.auth.admin.updateUserById(targetProfile.auth_user_id, {
      ban_duration: payload.active ? "none" : BAN_INACTIVE_DURATION,
    });
    if (banError) {
      await callerClient.rpc("admin_set_profile_status", {
        p_profile_id: targetProfile.id,
        p_active: !payload.active,
      });
      return jsonResponse({ error: "Não foi possível sincronizar o bloqueio de acesso." }, 500);
    }

    return jsonResponse({ ok: true });
  }

  if (payload.action === "archive" || payload.action === "restore") {
    const archived = payload.action === "archive";
    const { error: rpcError } = await callerClient.rpc("admin_archive_profile", {
      p_profile_id: targetProfile.id,
      p_archived: archived,
    });
    if (rpcError) {
      return jsonResponse(
        { error: mapFriendlyError(rpcError.message, "Não foi possível atualizar o arquivamento do usuário.") },
        400,
      );
    }

    const { error: banError } = await adminClient.auth.admin.updateUserById(targetProfile.auth_user_id, {
      ban_duration: archived ? BAN_INACTIVE_DURATION : "none",
    });
    if (banError) {
      await callerClient.rpc("admin_archive_profile", {
        p_profile_id: targetProfile.id,
        p_archived: !archived,
      });
      return jsonResponse({ error: "Não foi possível sincronizar o bloqueio no serviço de login." }, 500);
    }

    return jsonResponse({ ok: true });
  }

  return jsonResponse({ error: "Ação não suportada." }, 400);
});

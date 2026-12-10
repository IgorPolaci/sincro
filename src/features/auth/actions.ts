"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/env";
import { getServerEnv } from "@/lib/env.server";
import { cookies,headers } from "next/headers";
import { recordAuthEvent } from "@/services/auth-audit";
import { rateLimit } from "@/lib/rate-limit";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";
import { issueBusinessUnitHandoff } from "@/lib/business-unit-handoff";

async function assertPanelHost(): Promise<boolean> {
  const requestHeaders = await headers();
  const config = getDomainConfig();
  const host = resolveRequestHost(requestHeaders, undefined, config);
  const classification = classifyHost(host, config);
  return classification.kind === "APP" || classification.kind === "LEGACY_LOCAL";
}

export type AuthState = { error?: string };
export type PasswordState = { error?: string; success?: string };
const loginSchema=z.object({email:z.email("E-mail inválido"),password:z.string().min(6,"Senha inválida")});
const passwordSchema=z.object({password:z.string().min(10,"Use ao menos 10 caracteres."),confirmation:z.string()}).refine(value=>value.password===value.confirmation,{message:"As senhas não conferem.",path:['confirmation']});
const firstAccessPasswordSchema = z
  .object({
    password: z
      .string()
      .min(10, "Use ao menos 10 caracteres.")
      .max(128, "A senha excede o limite permitido.")
      .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
        message: "A senha deve conter letras e números.",
      }),
    confirmation: z.string(),
  })
  .refine((value) => value.password === value.confirmation, {
    message: "As senhas não conferem.",
    path: ["confirmation"],
  });
async function redirectAfterAuth(supabase: Awaited<ReturnType<typeof createClient>>): Promise<never> {
  const [{ data: units }, { data: isAdmin }] = await Promise.all([
    supabase
      .from("business_units")
      .select("id,type")
      .eq("active", true)
      .order("type"),
    supabase.rpc("is_org_admin"),
  ]);

  if (isAdmin === true) {
    redirect("/selecionar-negocio");
  }

  if (units && units.length === 1) {
    const unit = units[0];
    const requestHeaders = await headers();
    const config = getDomainConfig();
    const host = resolveRequestHost(requestHeaders, undefined, config);
    const classification = classifyHost(host, config);
    const targetKind = unit.type === "STORE_DELIVERY" ? "DELIVERY_APP" : "APP";
    if (classification.kind !== targetKind && classification.kind !== "LEGACY_LOCAL") {
      redirect(await issueBusinessUnitHandoff(unit.id, unit.type === "STORE_DELIVERY" ? "DELIVERY" : "ASSISTANCE"));
    }
    (await cookies()).set("sincro_business_unit", units[0].id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    redirect("/dashboard");
  }

  redirect("/selecionar-negocio");
}

export async function login(_:AuthState,formData:FormData):Promise<AuthState>{
  if(!(await assertPanelHost())) return {error:"Acesso administrativo não permitido neste domínio."};
  if(!isSupabaseConfigured()) return {error:"Configure as variáveis do Supabase antes de entrar."};
  const parsed=loginSchema.safeParse(Object.fromEntries(formData)); if(!parsed.success)return {error:parsed.error.issues[0]?.message};
  const limit=await rateLimit('login',parsed.data.email,10,900);if(!limit.allowed)return {error:`Muitas tentativas. Aguarde ${limit.retryAfter} segundos.`};
  const supabase=await createClient(); const {error}=await supabase.auth.signInWithPassword(parsed.data);
  const requestHeaders=await headers();const ip=requestHeaders.get('x-forwarded-for')?.split(',')[0]?.trim();const agent=requestHeaders.get('user-agent')??undefined;
  if(error){await recordAuthEvent(parsed.data.email,'LOGIN_FAILED',ip,agent);return {error:"E-mail ou senha inválidos."};}
  await recordAuthEvent(parsed.data.email,'LOGIN',ip,agent);
  return redirectAfterAuth(supabase);
}
export async function logout(){const supabase=await createClient();await supabase.auth.signOut();(await cookies()).delete('sincro_business_unit');redirect("/login");}
export async function requestPasswordReset(formData:FormData):Promise<void>{
  if(!(await assertPanelHost())) return;
  const email=z.email().safeParse(formData.get("email"));if(!email.success)return;
  const limit=await rateLimit('password-reset',email.data,3,900);if(!limit.allowed)return;
  const { APP_URL }=getServerEnv();
  const panelOrigin = APP_URL.replace(/\/+$/, "");
  const supabase=await createClient();await supabase.auth.resetPasswordForEmail(email.data,{redirectTo:`${panelOrigin}/auth/confirm?next=/redefinir-senha`});
}
export async function updatePassword(_:PasswordState,formData:FormData):Promise<PasswordState>{if(!(await assertPanelHost()))return {error:"Operação indisponível neste domínio."};const parsed=passwordSchema.safeParse(Object.fromEntries(formData));if(!parsed.success)return {error:parsed.error.issues[0]?.message};const supabase=await createClient();const {data:{user}}=await supabase.auth.getUser();if(!user)return {error:'O link expirou ou esta sessão não é válida. Solicite uma nova recuperação.'};const {error}=await supabase.auth.updateUser({password:parsed.data.password});if(error)return {error:'Não foi possível atualizar a senha. Solicite um novo link.'};return {success:'Senha atualizada. Entre novamente para continuar.'};}

export async function completeFirstAccessPassword(_: PasswordState, formData: FormData): Promise<PasswordState> {
  if (!(await assertPanelHost())) {
    return { error: "Operação indisponível neste domínio." };
  }
  const parsed = firstAccessPasswordSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  const { error: authError } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (authError) {
    return { error: "Não foi possível atualizar a senha. Tente uma combinação mais forte." };
  }

  const { error: rpcError } = await supabase.rpc("clear_must_change_password");
  if (rpcError) {
    return { error: "Senha alterada, mas não foi possível liberar o acesso. Tente novamente." };
  }

  return redirectAfterAuth(supabase);
}

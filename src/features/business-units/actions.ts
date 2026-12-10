"use server";

import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { issueBusinessUnitHandoff } from "@/lib/business-unit-handoff";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";

const selectionSchema = z.object({ businessUnitId: z.uuid(), returnTo: z.enum(["/dashboard"]).optional() });

export async function selectBusinessUnit(formData: FormData) {
  const parsed = selectionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return;

  const supabase = await createClient();
  const { data: authorized } = await supabase.rpc("user_has_business_unit_access", {
    p_business_unit_id: parsed.data.businessUnitId,
  });
  if (authorized !== true) {
    (await cookies()).delete("sincro_business_unit");
    redirect("/selecionar-negocio?acesso=negado");
  }

  const { data } = await supabase
    .from("business_units")
    .select("id,type")
    .eq("id", parsed.data.businessUnitId)
    .eq("active", true)
    .maybeSingle();

  const cookieStore = await cookies();
  if (!data) {
    cookieStore.delete("sincro_business_unit");
    revalidatePath("/", "layout");
    redirect("/selecionar-negocio?motivo=unidade-revogada");
  }

  const requestHeaders = await headers();
  const config = getDomainConfig();
  const currentHost = resolveRequestHost(requestHeaders, undefined, config);
  const currentClassification = classifyHost(currentHost, config);
  const targetClassification = data.type === "STORE_DELIVERY" ? "DELIVERY_APP" : "APP";
  const sameHost =
    currentClassification.kind === targetClassification || currentClassification.kind === "LEGACY_LOCAL";

  if (!sameHost) {
    cookieStore.delete("sincro_business_unit");
    redirect(await issueBusinessUnitHandoff(data.id, data.type === "STORE_DELIVERY" ? "DELIVERY" : "ASSISTANCE"));
  }

  cookieStore.set("sincro_business_unit", data.id, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  revalidatePath("/", "layout");
  if (parsed.data.returnTo) redirect(parsed.data.returnTo);
}

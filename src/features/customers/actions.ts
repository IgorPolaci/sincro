"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { customerSchema, type CustomerInput } from "@/lib/validations/customer";

export type MutationResult = { error?: string };

export async function createCustomer(input: CustomerInput): Promise<MutationResult> {
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };

  const supabase = await createClient();
  const [{ data: org }, { data: actor }] = await Promise.all([
    supabase.rpc("current_organization_id"),
    supabase.rpc("current_profile_id"),
  ]);
  if (!org || !actor) return { error: "Sessão inválida." };

  const { error } = await supabase.from("customers").insert({
    ...parsed.data,
    email: parsed.data.email || null,
    organization_id: org,
    business_unit_id: current.id,
    created_by: actor,
    updated_by: actor,
  });

  if (error)
    return {
      error:
        error.code === "23505"
          ? "Já existe um cliente com este documento nesta unidade."
          : "Não foi possível cadastrar o cliente.",
    };

  revalidatePath("/clientes");
  redirect("/clientes");
}

export async function trashCustomer(id: string) {
  const { current } = await getBusinessUnitContext();
  const supabase = await createClient();
  const { data: actor } = await supabase.rpc("current_profile_id");
  let query = supabase.from("customers").update({
    deleted_at: new Date().toISOString(),
    deleted_by: actor,
    updated_by: actor,
  }).eq("id", id);
  if (current) query = query.eq("business_unit_id", current.id);
  await query;
  revalidatePath("/clientes");
}

export async function restoreCustomer(id: string) {
  const { current } = await getBusinessUnitContext();
  const supabase = await createClient();
  const { data: actor } = await supabase.rpc("current_profile_id");
  let query = supabase.from("customers").update({
    deleted_at: null,
    deleted_by: null,
    updated_by: actor,
  }).eq("id", id);
  if (current) query = query.eq("business_unit_id", current.id);
  await query;
  revalidatePath("/configuracoes/lixeira");
}

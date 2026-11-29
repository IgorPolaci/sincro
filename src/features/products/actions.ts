"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { can } from "@/lib/permissions";
import {
  productAccessoryClassificationSchema,
  productSchema,
  type ProductFormValues,
} from "@/lib/validations/product";
import type { MutationResult } from "@/features/customers/actions";

export async function createProduct(input: ProductFormValues): Promise<MutationResult> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  if (!(await can({}, "product.create"))) return { error: "Você não possui permissão para cadastrar produtos." };
  const supabase = await createClient();
  const [{ data: org }, { data: actor }] = await Promise.all([
    supabase.rpc("current_organization_id"),
    supabase.rpc("current_profile_id"),
  ]);
  const { error } = await supabase.from("products").insert({
    ...parsed.data,
    is_accessory: parsed.data.is_accessory ?? false,
    organization_id: org,
    created_by: actor,
    updated_by: actor,
  });
  if (error)
    return {
      error: error.code === "23505" ? "SKU ou código de barras já cadastrado." : "Não foi possível cadastrar o produto.",
    };
  revalidatePath("/produtos");
  revalidatePath("/relatorios");
  redirect("/produtos");
}

export async function updateProductAccessoryClassification(input: unknown): Promise<MutationResult> {
  const parsed = productAccessoryClassificationSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados de classificação inválidos." };
  if (!(await can({}, "product.update"))) return { error: "Você não possui permissão para atualizar produtos." };
  const supabase = await createClient();
  const [{ data: org }, { data: actor }] = await Promise.all([
    supabase.rpc("current_organization_id"),
    supabase.rpc("current_profile_id"),
  ]);
  if (!org) return { error: "Organização não identificada." };
  const { data, error } = await supabase
    .from("products")
    .update({
      is_accessory: parsed.data.isAccessory,
      updated_by: actor,
    })
    .eq("id", parsed.data.productId)
    .eq("organization_id", org)
    .select("id")
    .maybeSingle();
  if (error || !data) return { error: "Não foi possível atualizar a classificação do produto." };
  revalidatePath("/produtos");
  revalidatePath(`/produtos/${parsed.data.productId}`);
  revalidatePath("/relatorios");
  return {};
}

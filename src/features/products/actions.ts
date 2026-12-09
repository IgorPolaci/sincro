"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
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
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  if (!(await can({ businessUnitId: current.id }, "product.create")))
    return { error: "Você não possui permissão para cadastrar produtos." };
  const supabase = await createClient();
  const [{ data: org }, { data: actor }] = await Promise.all([
    supabase.rpc("current_organization_id"),
    supabase.rpc("current_profile_id"),
  ]);
  const { error } = await supabase.from("products").insert({
    ...parsed.data,
    barcode: parsed.data.barcode || null,
    description: parsed.data.description || null,
    location: parsed.data.location || null,
    notes: parsed.data.notes || null,
    is_accessory: parsed.data.is_accessory ?? false,
    organization_id: org,
    business_unit_id: current.id,
    created_by: actor,
    updated_by: actor,
  });
  if (error) {
    const details = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
    const conflictMessage = details.includes("barcode")
      ? "Código de barras já cadastrado nesta unidade."
      : details.includes("sku")
        ? "SKU já cadastrado nesta unidade."
        : "SKU ou código de barras já cadastrado nesta unidade.";
    return {
      error: error.code === "23505" ? conflictMessage : "Não foi possível cadastrar o produto.",
    };
  }
  revalidatePath("/produtos");
  revalidatePath("/relatorios");
  redirect("/produtos");
}

export async function updateProductAccessoryClassification(input: unknown): Promise<MutationResult> {
  const parsed = productAccessoryClassificationSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados de classificação inválidos." };
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  if (!(await can({ businessUnitId: current.id }, "product.update")))
    return { error: "Você não possui permissão para atualizar produtos." };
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
    .eq("business_unit_id", current.id)
    .select("id")
    .maybeSingle();
  if (error || !data) return { error: "Não foi possível atualizar a classificação do produto." };
  revalidatePath("/produtos");
  revalidatePath(`/produtos/${parsed.data.productId}`);
  revalidatePath("/relatorios");
  return {};
}

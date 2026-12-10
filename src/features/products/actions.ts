"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { can } from "@/lib/permissions";
import {
  controlledProductDeleteSchema,
  productAccessoryClassificationSchema,
  productSchema,
  type ProductFormValues,
} from "@/lib/validations/product";
import type { MutationResult } from "@/features/customers/actions";

export type DeletionImpactSku = {
  variation_id: string | null;
  attribute_value: string | null;
  variation_active: boolean;
  product_id: string;
  sku: string;
  name: string;
  physical_stock: number;
  reserved_stock: number;
  pending_online_orders: number;
  open_service_orders: number;
  is_shared_link: boolean;
  is_parent_container: boolean;
};

export type ProductDeletionImpact = {
  product_id: string;
  variation_id: string | null;
  listing_id: string | null;
  product_name: string;
  is_published: boolean;
  is_variable: boolean;
  variation_attribute_name: string | null;
  target_label: string;
  can_delete: boolean;
  can_adjust_inventory: boolean;
  block_reasons: string[];
  total_physical_stock: number;
  total_reserved_stock: number;
  skus: DeletionImpactSku[];
  impact_signature: string;
};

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

export async function updateAssistanceProduct(productId: string, input: ProductFormValues): Promise<MutationResult> {
  const parsed = productSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  if (!(await can({ businessUnitId: current.id }, "product.update"))) {
    return { error: "Você não possui permissão para atualizar produtos." };
  }
  const supabase = await createClient();
  const [{ data: org }, { data: actor }] = await Promise.all([
    supabase.rpc("current_organization_id"),
    supabase.rpc("current_profile_id"),
  ]);
  if (!org) return { error: "Organização não identificada." };
  const { error } = await supabase
    .from("products")
    .update({
      ...parsed.data,
      barcode: parsed.data.barcode || null,
      description: parsed.data.description || null,
      location: parsed.data.location || null,
      notes: parsed.data.notes || null,
      is_accessory: parsed.data.is_accessory ?? false,
      updated_by: actor,
    })
    .eq("id", productId)
    .eq("organization_id", org)
    .eq("business_unit_id", current.id)
    .is("deleted_at", null);

  if (error) {
    const details = `${error.message ?? ""} ${error.details ?? ""}`.toLowerCase();
    return {
      error:
        error.code === "23505"
          ? details.includes("barcode")
            ? "Código de barras já cadastrado nesta unidade."
            : "SKU já cadastrado nesta unidade."
          : "Não foi possível atualizar o produto.",
    };
  }
  revalidatePath("/produtos");
  revalidatePath(`/produtos/${productId}`);
  revalidatePath("/relatorios");
  return {};
}

export async function getProductDeletionImpact(
  productId: string,
  variationId?: string | null,
): Promise<{ error?: string; impact?: ProductDeletionImpact }> {
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_product_deletion_impact", {
    p_product_id: productId,
    p_variation_id: variationId || null,
  });
  if (error) {
    return { error: error.message || "Não foi possível verificar o impacto da exclusão." };
  }
  return { impact: data as unknown as ProductDeletionImpact };
}

export async function deleteProductControlled(input: unknown): Promise<{
  error?: string;
  concurrencyConflict?: boolean;
  result?: {
    deleted: boolean;
    idempotent: boolean;
    exit_movements_count: number;
    total_written_off: number;
  };
}> {
  const parsed = controlledProductDeleteSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Confirmação incompleta." };
  }
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("delete_product_controlled", {
    p_input: {
      product_id: parsed.data.productId,
      variation_id: parsed.data.variationId,
      confirm_delete: parsed.data.confirmDelete,
      confirm_stock_writeoff: parsed.data.confirmStockWriteoff,
      expected_stock_total: parsed.data.expectedStockTotal,
      expected_impact_signature: parsed.data.expectedImpactSignature,
      reason: parsed.data.reason ?? "",
      client_request_id: parsed.data.clientRequestId,
    },
  });

  if (error) {
    const msg = error.message || "Não foi possível concluir a exclusão.";
    return {
      error: msg,
      concurrencyConflict: msg.includes("mudou desde a verificação"),
    };
  }

  revalidatePath("/produtos");
  revalidatePath(`/produtos/${parsed.data.productId}`);
  revalidatePath("/ecommerce");
  revalidatePath("/ecommerce/produtos");
  revalidatePath("/estoque");
  revalidatePath("/estoque/movimentacao");
  revalidatePath("/vendas/nova");
  revalidatePath("/relatorios");
  revalidatePath("/configuracoes/lixeira");
  revalidatePath("/loja");

  return {
    result: data as {
      deleted: boolean;
      idempotent: boolean;
      exit_movements_count: number;
      total_written_off: number;
    },
  };
}

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { serviceCatalogItemSchema } from "@/lib/validations/service-order";

export type ServiceCatalogOption = {
  id: string;
  name: string;
  description: string | null;
  price: number;
  warranty_days: number;
  position: number;
};

export type ServiceCatalogRow = ServiceCatalogOption & {
  estimated_minutes: number | null;
  active: boolean;
};

function mapCatalogError(error: { message?: string; code?: string }, fallback: string): string {
  if (error.message?.includes("Acesso negado")) {
    return "Você não possui permissão para gerenciar o catálogo de serviços.";
  }
  if (error.message?.includes("Já existe um serviço com este nome") || error.code === "23505") {
    return "Já existe um serviço com este nome no catálogo.";
  }
  if (error.message?.includes("Serviço não encontrado")) {
    return "Serviço não encontrado no catálogo.";
  }
  return fallback;
}

function revalidateCatalogPaths() {
  revalidatePath("/configuracoes/servicos");
  revalidatePath("/ordens-de-servico/nova");
  revalidatePath("/ordens-de-servico");
}

export async function saveServiceCatalogItemAction(
  input: unknown,
): Promise<{ success?: boolean; error?: string }> {
  const parsed = serviceCatalogItemSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos do serviço." };
  }

  if (!(await can({}, "service_catalog.manage"))) {
    return { error: "Você não possui permissão para gerenciar o catálogo de serviços." };
  }

  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("upsert_service_catalog_item", {
    p_id: d.id ?? null,
    p_name: d.name,
    p_description: d.description ?? null,
    p_price: d.price,
    p_warranty_days: d.warrantyDays,
    p_estimated_minutes: d.estimatedMinutes ?? null,
    p_active: d.active,
    p_position: d.position,
  });

  if (error) {
    return { error: mapCatalogError(error, "Não foi possível salvar o serviço.") };
  }

  revalidateCatalogPaths();
  return { success: true };
}

const toggleSchema = z.object({
  id: z.uuid("Serviço inválido."),
  active: z.boolean(),
});

export async function toggleServiceCatalogItemActiveAction(
  input: unknown,
): Promise<{ success?: boolean; error?: string }> {
  const parsed = toggleSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos." };
  }

  if (!(await can({}, "service_catalog.manage"))) {
    return { error: "Você não possui permissão para gerenciar o catálogo de serviços." };
  }

  const supabase = await createClient();
  const { data: existing, error: fetchError } = await supabase
    .from("service_catalog")
    .select("id,name,description,price,warranty_days,estimated_minutes,position")
    .eq("id", parsed.data.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (fetchError || !existing) {
    return { error: "Serviço não encontrado no catálogo." };
  }

  const { error } = await supabase.rpc("upsert_service_catalog_item", {
    p_id: existing.id,
    p_name: existing.name,
    p_description: existing.description,
    p_price: Number(existing.price),
    p_warranty_days: existing.warranty_days,
    p_estimated_minutes: existing.estimated_minutes,
    p_active: parsed.data.active,
    p_position: existing.position,
  });

  if (error) {
    return { error: mapCatalogError(error, "Não foi possível atualizar o status do serviço.") };
  }

  revalidateCatalogPaths();
  return { success: true };
}

const idSchema = z.uuid("Serviço inválido.");

export async function archiveServiceCatalogItemAction(
  id: string,
): Promise<{ success?: boolean; error?: string }> {
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) {
    return { error: "Serviço inválido." };
  }

  if (!(await can({}, "service_catalog.manage"))) {
    return { error: "Você não possui permissão para arquivar serviços." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("archive_service_catalog_item", {
    p_id: parsed.data,
  });

  if (error) {
    return { error: mapCatalogError(error, "Não foi possível arquivar o serviço.") };
  }

  revalidateCatalogPaths();
  return { success: true };
}

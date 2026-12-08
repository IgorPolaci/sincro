"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { can } from "@/lib/permissions";
import {
  customerSchema,
  normalizeCustomerPayload,
  type CustomerInput,
} from "@/lib/validations/customer";

export type MutationResult = { error?: string };
export type InlineCustomerResult = {
  id?: string;
  name?: string;
  document?: string | null;
  phone?: string | null;
  whatsapp?: string | null;
  city?: string | null;
  state?: string | null;
  hasAddress?: boolean;
  error?: string;
};

const uuidSchema = z.uuid("Cliente inválido.");

function mapCustomerRpcError(error: { code?: string; message?: string }, fallback: string): string {
  if (error.code === "23505") {
    return "Já existe um cliente com este documento nesta unidade.";
  }
  if (error.message?.includes("Acesso negado")) {
    return "Você não possui permissão para realizar esta ação.";
  }
  if (error.message?.includes("Cliente não encontrado")) {
    return "Cliente não encontrado nesta unidade.";
  }
  return fallback;
}

export async function createCustomer(input: CustomerInput): Promise<MutationResult> {
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  if (!(await can({ businessUnitId: current.id }, "customer.create"))) {
    return { error: "Você não possui permissão para cadastrar clientes." };
  }

  const normalized = normalizeCustomerPayload(parsed.data);
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_customer", {
    p_customer: {
      ...normalized.customer,
      business_unit_id: current.id,
    },
    p_address: normalized.address,
  });

  if (error) {
    return {
      error: mapCustomerRpcError(error, "Não foi possível cadastrar o cliente."),
    };
  }

  revalidatePath("/clientes");
  redirect("/clientes");
}

export async function updateCustomer(
  customerId: string,
  input: CustomerInput,
): Promise<MutationResult> {
  const idParsed = uuidSchema.safeParse(customerId);
  if (!idParsed.success) return { error: "Cliente inválido." };

  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  if (!(await can({ businessUnitId: current.id }, "customer.update"))) {
    return { error: "Você não possui permissão para editar clientes." };
  }

  const normalized = normalizeCustomerPayload(parsed.data);
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_customer", {
    p_customer_id: idParsed.data,
    p_customer: normalized.customer,
    p_address: normalized.address,
  });

  if (error) {
    return {
      error: mapCustomerRpcError(error, "Não foi possível atualizar o cliente."),
    };
  }

  revalidatePath("/clientes");
  revalidatePath(`/clientes/${idParsed.data}`);
  revalidatePath(`/clientes/${idParsed.data}/editar`);
  redirect(`/clientes/${idParsed.data}`);
}

export async function saveCustomerInline(
  input: CustomerInput,
  customerId?: string,
): Promise<InlineCustomerResult> {
  const parsed = customerSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };

  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };

  const normalized = normalizeCustomerPayload(parsed.data);
  const supabase = await createClient();

  if (customerId) {
    const idParsed = uuidSchema.safeParse(customerId);
    if (!idParsed.success) return { error: "Cliente inválido." };
    if (!(await can({ businessUnitId: current.id }, "customer.update"))) {
      return { error: "Você não possui permissão para editar clientes." };
    }
    const { data, error } = await supabase.rpc("update_customer", {
      p_customer_id: idParsed.data,
      p_customer: normalized.customer,
      p_address: normalized.address,
    });
    if (error || !data) {
      return { error: mapCustomerRpcError(error ?? {}, "Não foi possível atualizar o cliente.") };
    }
    revalidatePath("/clientes");
    revalidatePath(`/clientes/${idParsed.data}`);
    return {
      id: String(data),
      name: normalized.customer.name,
      document: normalized.customer.document,
      phone: normalized.customer.phone,
      whatsapp: normalized.customer.whatsapp,
      city: normalized.address.city,
      state: normalized.address.state,
      hasAddress: Boolean(normalized.address.street && normalized.address.city && normalized.address.state),
    };
  }

  if (!(await can({ businessUnitId: current.id }, "customer.create"))) {
    return { error: "Você não possui permissão para cadastrar clientes." };
  }

  const { data, error } = await supabase.rpc("create_customer", {
    p_customer: {
      ...normalized.customer,
      business_unit_id: current.id,
    },
    p_address: normalized.address,
  });

  if (error || !data) {
    return { error: mapCustomerRpcError(error ?? {}, "Não foi possível cadastrar o cliente.") };
  }

  revalidatePath("/clientes");
  return {
    id: String(data),
    name: normalized.customer.name,
    document: normalized.customer.document,
    phone: normalized.customer.phone,
    whatsapp: normalized.customer.whatsapp,
    city: normalized.address.city,
    state: normalized.address.state,
    hasAddress: Boolean(normalized.address.street && normalized.address.city && normalized.address.state),
  };
}

export async function trashCustomer(id: string) {
  const { current } = await getBusinessUnitContext();
  const supabase = await createClient();
  const { data: actor } = await supabase.rpc("current_profile_id");
  let query = supabase
    .from("customers")
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: actor,
      updated_by: actor,
    })
    .eq("id", id);
  if (current) query = query.eq("business_unit_id", current.id);
  await query;
  revalidatePath("/clientes");
}

export async function restoreCustomer(id: string) {
  const { current } = await getBusinessUnitContext();
  const supabase = await createClient();
  const { data: actor } = await supabase.rpc("current_profile_id");
  let query = supabase
    .from("customers")
    .update({
      deleted_at: null,
      deleted_by: null,
      updated_by: actor,
    })
    .eq("id", id);
  if (current) query = query.eq("business_unit_id", current.id);
  await query;
  revalidatePath("/configuracoes/lixeira");
}

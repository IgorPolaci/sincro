"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { inventoryMovementSchema, inventoryTransferSchema } from "@/lib/validations/inventory";
import { getBusinessUnitContext } from "@/lib/business-units";

export async function moveInventory(_: { error?: string }, formData: FormData) {
  const parsed = inventoryMovementSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  const outbound = ["EXIT"].includes(parsed.data.type);
  const supabase = await createClient();
  const { error } = await supabase.rpc("adjust_inventory", {
    p_business_unit_id: current.id,
    p_product_id: parsed.data.productId,
    p_quantity: outbound ? -Math.abs(parsed.data.quantity) : Math.abs(parsed.data.quantity),
    p_type: parsed.data.type,
    p_reason: parsed.data.reason,
  });
  if (error)
    return {
      error: error.message.includes("insuficiente")
        ? "Estoque insuficiente para esta saída."
        : "Não foi possível movimentar o estoque.",
    };
  revalidatePath("/estoque");
  revalidatePath("/produtos");
  revalidatePath("/ecommerce");
  revalidatePath("/ecommerce/produtos");
  revalidatePath("/loja");
  redirect("/estoque");
}

export async function transferInventory(_: { error?: string }, formData: FormData) {
  const parsed = inventoryTransferSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { current, units } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione a unidade de origem." };
  if (current.id === parsed.data.toBusinessUnitId) return { error: "Selecione outra unidade como destino." };

  const targetUnit = units.find((u) => u.id === parsed.data.toBusinessUnitId);
  if (targetUnit && targetUnit.type !== current.type) {
    return { error: "Transferências entre Assistência Técnica e Loja/Delivery não são permitidas." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("transfer_inventory", {
    p_from_business_unit_id: current.id,
    p_to_business_unit_id: parsed.data.toBusinessUnitId,
    p_product_id: parsed.data.productId,
    p_quantity: parsed.data.quantity,
    p_reason: parsed.data.reason,
  });
  if (error) {
    if (error.message.includes("não são permitidas")) {
      return { error: "Transferências entre Assistência Técnica e Loja/Delivery não são permitidas." };
    }
    return {
      error: error.message.includes("insuficiente")
        ? "Estoque insuficiente na unidade de origem."
        : "Não foi possível transferir o estoque.",
    };
  }
  revalidatePath("/estoque");
  revalidatePath("/produtos");
  revalidatePath("/ecommerce");
  revalidatePath("/ecommerce/produtos");
  revalidatePath("/loja");
  redirect("/estoque");
}

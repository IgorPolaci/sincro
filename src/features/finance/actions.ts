"use server";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { cancelPayableSchema, payableSchema, settlePayableSchema } from "@/lib/validations/finance";

export type FinanceState = { error?: string; success?: string };

export async function createPayable(_: FinanceState, formData: FormData): Promise<FinanceState> {
  const parsed = payableSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("create_account_payable", {
    p_business_unit_id: current.id,
    p_supplier_id: parsed.data.supplierId,
    p_description: parsed.data.description,
    p_category: parsed.data.category || null,
    p_amount: parsed.data.amount,
    p_due_date: parsed.data.dueDate,
  });
  if (error) return { error: "Não foi possível criar a conta." };
  revalidatePath("/dashboard");
  return { success: "Conta a pagar criada." };
}

export async function settlePayable(_: FinanceState, formData: FormData): Promise<FinanceState> {
  const parsed = settlePayableSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("settle_account_payable", {
    p_payable_id: parsed.data.payableId,
    p_payment_method: parsed.data.paymentMethod,
    p_cash_session_id: parsed.data.cashSessionId,
  });
  if (error) return { error: error.message.includes("caixa") ? error.message : "Não foi possível quitar a conta." };
  revalidatePath("/vendas");
  revalidatePath("/vendas/nova");
  revalidatePath("/dashboard");
  return { success: "Conta quitada." };
}

export async function cancelPayable(_: FinanceState, formData: FormData): Promise<FinanceState> {
  const parsed = cancelPayableSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_account_payable", {
    p_payable_id: parsed.data.payableId,
    p_reason: parsed.data.reason,
  });
  if (error) return { error: "Não foi possível cancelar a conta." };
  revalidatePath("/dashboard");
  return { success: "Conta cancelada." };
}

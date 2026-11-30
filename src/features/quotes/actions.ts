"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { quoteConversionSchema, quoteSchema, quoteStatusSchema } from "@/lib/validations/quote";

export type QuoteResult = { error?: string; quoteId?: string };
export type QuoteState = { error?: string; success?: string };

export async function createQuote(input: unknown): Promise<QuoteResult> {
  const parsed = quoteSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_quote", {
    p_business_unit_id: current.id,
    p_customer_id: parsed.data.customerId,
    p_items: parsed.data.items,
    p_discount: parsed.data.discount,
    p_valid_until: parsed.data.validUntil || null,
    p_notes: parsed.data.notes || null,
  });
  if (error) return { error: "Não foi possível criar o orçamento." };
  revalidatePath("/orcamentos");
  return { quoteId: String(data) };
}

export async function setQuoteStatus(_: QuoteState, formData: FormData): Promise<QuoteState> {
  const parsed = quoteStatusSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_quote_status", {
    p_quote_id: parsed.data.quoteId,
    p_status: parsed.data.status,
  });
  if (error) return { error: "Não foi possível alterar o status." };
  revalidatePath("/orcamentos");
  revalidatePath(`/orcamentos/${parsed.data.quoteId}`);
  return { success: "Status atualizado." };
}

export async function convertQuote(_: QuoteState, formData: FormData): Promise<QuoteState> {
  const parsed = quoteConversionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("convert_quote_to_sale", {
    p_quote_id: parsed.data.quoteId,
    p_payments: [
      {
        method: parsed.data.method,
        amount: parsed.data.amount,
        reference: parsed.data.reference || undefined,
      },
    ],
    p_cash_session_id: undefined,
  });
  if (error)
    return {
      error: error.message.includes("Estoque insuficiente")
        ? error.message
        : "Não foi possível converter o orçamento.",
    };
  revalidatePath("/orcamentos");
  redirect(`/vendas/${data}`);
}

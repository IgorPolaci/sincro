"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { can } from "@/lib/permissions";
import { publicOrderSchema, quoteOrderSchema, transitionOrderSchema } from "@/lib/validations/delivery";
import { rateLimit } from "@/lib/rate-limit";
import { assertPanelActionAllowed, assertPublicStoreAccess } from "@/lib/public-store";

export type QuoteIssue = {
  code: string;
  message: string;
  product_id?: string;
  variation_id?: string;
  zone_id?: string;
  coupon_code?: string;
  available?: number;
};

export type PublicOrderQuote = {
  valid?: boolean;
  issues?: QuoteIssue[];
  subtotal: number;
  delivery_fee: number;
  discount: number;
  total: number;
  coupon: {
    code: string;
    valid: boolean;
    discount: number;
    message: string | null;
  };
  items: Array<{
    product_id: string;
    variation_id?: string | null;
    variation_attribute?: string | null;
    variation_value?: string | null;
    sku?: string;
    name: string;
    quantity: number;
    unit_price: number;
    total: number;
    available?: number;
  }>;
};

export type PublicOrderResult = {
  error?: string;
  code?:
    | "STORE_CLOSED"
    | "UNAVAILABLE"
    | "OUT_OF_STOCK"
    | "MINIMUM_ORDER"
    | "INVALID_COUPON"
    | "INVALID_CHANGE"
    | "PRICE_CHANGED"
    | "UNKNOWN";
  order?: { number: string; public_code: string; total: number };
  newQuote?: PublicOrderQuote;
};

export type OrderActionState = { error?: string; success?: string };

const checkoutAttemptSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  sessionToken: z.string().trim().min(1).max(120),
  hadCouponAttempt: z.boolean(),
  couponCode: z.string().trim().max(64).nullish(),
});

export async function quotePublicOrder(input: unknown): Promise<{ error?: string; quote?: PublicOrderQuote }> {
  const parsed = quoteOrderSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Dados da cotação inválidos." };

  const storeAccess = await assertPublicStoreAccess(parsed.data.slug);
  if (!storeAccess.ok) return { error: storeAccess.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("quote_public_order", {
    p_slug: storeAccess.slug,
    p_fulfillment: parsed.data.fulfillment,
    p_delivery_zone_id: parsed.data.deliveryZoneId ?? undefined,
    p_coupon_code: parsed.data.couponCode ?? undefined,
    p_items: parsed.data.items,
  });

  if (error) {
    return { error: error.message || "Não foi possível calcular o resumo do pedido." };
  }

  return { quote: data as PublicOrderQuote };
}

export async function recordCheckoutAttemptAction(input: {
  slug: string;
  sessionToken: string;
  hadCouponAttempt: boolean;
  couponCode?: string | null;
}): Promise<{ success: boolean; error?: string }> {
  const parsed = checkoutAttemptSchema.safeParse(input);
  if (!parsed.success) return { success: false, error: "Parâmetros inválidos." };
  const storeAccess = await assertPublicStoreAccess(parsed.data.slug);
  if (!storeAccess.ok) return { success: false, error: storeAccess.error };

  const supabase = await createClient();
  const { error } = await supabase.rpc("record_checkout_attempt", {
    p_slug: storeAccess.slug,
    p_session_token: parsed.data.sessionToken,
    p_had_coupon_attempt: parsed.data.hadCouponAttempt,
    p_coupon_code: parsed.data.couponCode ?? undefined,
  });
  if (error) return { success: false, error: error.message };
  return { success: true };
}

export async function createPublicOrder(input: unknown): Promise<PublicOrderResult> {
  const parsed = publicOrderSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Revise o pedido." };

  const storeAccess = await assertPublicStoreAccess(parsed.data.slug);
  if (!storeAccess.ok) return { error: storeAccess.error, code: "UNAVAILABLE" };

  const limit = await rateLimit("public-checkout", `${storeAccess.slug}:${parsed.data.customerPhone}`, 8, 900);
  if (!limit.allowed) return { error: `Muitas tentativas. Aguarde ${limit.retryAfter} segundos.` };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_public_order", {
    p_slug: storeAccess.slug,
    p_customer_name: parsed.data.customerName,
    p_customer_phone: parsed.data.customerPhone,
    p_fulfillment: parsed.data.fulfillment,
    p_delivery_zone_id: parsed.data.deliveryZoneId,
    p_address: parsed.data.address,
    p_payment_method: parsed.data.paymentMethod,
    p_cash_change_for: parsed.data.cashChangeFor,
    p_coupon_code: parsed.data.couponCode || null,
    p_items: parsed.data.items,
    p_notes: parsed.data.notes || null,
    p_checkout_token: parsed.data.checkoutToken ?? undefined,
    p_expected_total: parsed.data.expectedTotal ?? undefined,
    p_expected_subtotal: parsed.data.expectedSubtotal ?? undefined,
    p_expected_delivery_fee: parsed.data.expectedDeliveryFee ?? undefined,
    p_expected_discount: parsed.data.expectedDiscount ?? undefined,
    p_client_request_id: parsed.data.clientRequestId ?? undefined,
  });

  if (error) {
    if (error.message.includes("PRECO_ALTERADO:")) {
      const rawJson = error.message.split("PRECO_ALTERADO:")[1];
      try {
        const newQuote = JSON.parse(rawJson);
        return {
          error: "O total do pedido foi alterado durante a confirmação. Por favor, revise o novo resumo e confirme novamente.",
          code: "PRICE_CHANGED",
          newQuote,
        };
      } catch {
        return {
          error: "O total do pedido foi alterado durante a confirmação. Por favor, revise o novo resumo e confirme novamente.",
          code: "PRICE_CHANGED",
        };
      }
    }
    const mapped = mapPublicOrderError(error.message);
    return { error: mapped.error, code: mapped.code };
  }

  const order = data as { number: string; public_code: string; total: number };
  return { order };
}

export async function transitionOrder(_: OrderActionState, formData: FormData): Promise<OrderActionState> {
  const panelAccess = await assertPanelActionAllowed();
  if (!panelAccess.ok) return { error: panelAccess.error };
  const parsed = transitionOrderSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const { current } = await getBusinessUnitContext();
  if (current?.type !== "STORE_DELIVERY") return { error: "Selecione a unidade Loja e Delivery." };
  if (!(await can({ businessUnitId: current.id }, "delivery.manage"))) {
    return { error: "Você não possui permissão para operar pedidos." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("transition_online_order", {
    p_order_id: parsed.data.orderId,
    p_status: parsed.data.status,
    p_notes: parsed.data.notes || null,
    p_cash_session_id: undefined,
  });
  if (error) return { error: mapOrderError(error.message) };
  revalidatePath("/pedidos");
  revalidatePath("/estoque");
  revalidatePath("/relatorios");
  revalidatePath("/dashboard");
  return { success: "Status atualizado." };
}

export type CheckoutConversionMetrics = {
  initiated: number;
  completed: number;
  conversion_rate: number;
  with_coupon: { initiated: number; completed: number; conversion_rate: number };
  without_coupon: { initiated: number; completed: number; conversion_rate: number };
};

export async function getCheckoutConversionMetricsAction(
  from?: string,
  to?: string,
): Promise<{
  error?: string;
  metrics?: CheckoutConversionMetrics;
}> {
  const panelAccess = await assertPanelActionAllowed();
  if (!panelAccess.ok) return { error: panelAccess.error };
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_checkout_conversion_metrics", {
    p_business_unit_id: current.id,
    p_from: from ? `${from}T00:00:00-03:00` : undefined,
    p_to: to ? `${to}T23:59:59.999-03:00` : undefined,
  });
  if (error) return { error: error.message };
  return { metrics: data as unknown as CheckoutConversionMetrics };
}

function mapOrderError(message: string) {
  for (const known of [
    "Loja fechada",
    "Modalidade indisponível",
    "Estoque insuficiente",
    "Pedido abaixo do valor mínimo",
    "Cupom inválido",
    "Troco inválido",
    "Transição de status inválida",
    "Abra o caixa",
  ])
    if (message.includes(known)) return message;
  return "Não foi possível processar o pedido.";
}

function mapPublicOrderError(message: string): Pick<PublicOrderResult, "error" | "code"> {
  if (message.includes("Loja fechada"))
    return { error: "Loja fechada. Tente novamente no próximo horário de funcionamento.", code: "STORE_CLOSED" };
  if (
    message.includes("Modalidade indisponível") ||
    message.includes("Produto indisponível") ||
    message.includes("Produto não publicado") ||
    message.includes("Variação selecionada") ||
    message.includes("Selecione uma variação") ||
    message.includes("Opção de produto inválida") ||
    message.includes("Área ou endereço de entrega inválido")
  ) {
    return { error: message, code: "UNAVAILABLE" };
  }
  if (message.includes("Estoque insuficiente")) return { error: message, code: "OUT_OF_STOCK" };
  if (message.includes("Pedido abaixo")) return { error: message, code: "MINIMUM_ORDER" };
  if (message.includes("Cupom inválido")) return { error: message, code: "INVALID_COUPON" };
  if (message.includes("Troco inválido")) return { error: message, code: "INVALID_CHANGE" };
  return { error: "Não foi possível processar o pedido.", code: "UNKNOWN" };
}

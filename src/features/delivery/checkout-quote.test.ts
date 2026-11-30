import { describe, expect, it } from "vitest";

type QuoteItem = {
  productId: string;
  unitPrice: number;
  quantity: number;
};

type Coupon = {
  code: string;
  type: "PERCENTAGE" | "FIXED";
  value: number;
  minimum_order: number;
  active: boolean;
};

function calculateMockQuote({
  items,
  fulfillment,
  zoneFee,
  coupon,
  appliedCouponCode,
}: {
  items: QuoteItem[];
  fulfillment: "DELIVERY" | "PICKUP" | "LOCAL";
  zoneFee: number;
  coupon?: Coupon | null;
  appliedCouponCode?: string | null;
}) {
  const subtotal = items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const delivery_fee = fulfillment === "DELIVERY" ? zoneFee : 0;

  let discount = 0;
  let couponResult = {
    code: appliedCouponCode || "",
    valid: false,
    discount: 0,
    message: null as string | null,
  };

  if (appliedCouponCode) {
    if (!coupon || !coupon.active || coupon.code.toUpperCase() !== appliedCouponCode.toUpperCase()) {
      couponResult.message = "Cupom não encontrado ou inativo.";
    } else if (coupon.minimum_order > 0 && subtotal < coupon.minimum_order) {
      couponResult.message = `Pedido mínimo para este cupom é de R$ ${coupon.minimum_order.toFixed(2)}.`;
    } else {
      if (coupon.type === "PERCENTAGE") {
        discount = Math.round(((subtotal * coupon.value) / 100) * 100) / 100;
      } else {
        discount = Math.min(coupon.value, subtotal);
      }
      couponResult = {
        code: coupon.code,
        valid: true,
        discount,
        message: null,
      };
    }
  }

  const total = Math.max(0, subtotal + delivery_fee - discount);

  return {
    subtotal,
    delivery_fee,
    discount,
    total,
    coupon: couponResult,
  };
}

describe("Cotação e regras do Checkout da Loja/Delivery", () => {
  const coupon10Off: Coupon = {
    code: "DEZOFF",
    type: "PERCENTAGE",
    value: 10,
    minimum_order: 50,
    active: true,
  };

  const couponFixed20: Coupon = {
    code: "FIXO20",
    type: "FIXED",
    value: 20,
    minimum_order: 80,
    active: true,
  };

  it("calcula cotação dinâmica com itens, entrega, cupom percentual válido e total", () => {
    const items: QuoteItem[] = [
      { productId: "p-1", unitPrice: 30, quantity: 2 }, // 60
      { productId: "p-2", unitPrice: 40, quantity: 1 }, // 40 -> subtotal 100
    ];

    const quote = calculateMockQuote({
      items,
      fulfillment: "DELIVERY",
      zoneFee: 12,
      coupon: coupon10Off,
      appliedCouponCode: "DEZOFF",
    });

    expect(quote.subtotal).toBe(100);
    expect(quote.delivery_fee).toBe(12);
    expect(quote.discount).toBe(10); // 10% de 100
    expect(quote.total).toBe(102); // 100 + 12 - 10
    expect(quote.coupon.valid).toBe(true);
  });

  it("calcula desconto com cupom de valor fixo", () => {
    const items: QuoteItem[] = [
      { productId: "p-1", unitPrice: 50, quantity: 2 }, // 100
    ];

    const quote = calculateMockQuote({
      items,
      fulfillment: "DELIVERY",
      zoneFee: 10,
      coupon: couponFixed20,
      appliedCouponCode: "FIXO20",
    });

    expect(quote.subtotal).toBe(100);
    expect(quote.discount).toBe(20);
    expect(quote.total).toBe(90);
  });

  it("invalida cupom se o subtotal não atingir o pedido mínimo exigido", () => {
    const items: QuoteItem[] = [
      { productId: "p-1", unitPrice: 30, quantity: 1 }, // 30 (mínimo é 50)
    ];

    const quote = calculateMockQuote({
      items,
      fulfillment: "DELIVERY",
      zoneFee: 10,
      coupon: coupon10Off,
      appliedCouponCode: "DEZOFF",
    });

    expect(quote.subtotal).toBe(30);
    expect(quote.discount).toBe(0);
    expect(quote.coupon.valid).toBe(false);
    expect(quote.coupon.message).toContain("Pedido mínimo");
    expect(quote.total).toBe(40); // 30 + 10
  });

  it("zera taxa de entrega na modalidade Retirada (PICKUP)", () => {
    const items: QuoteItem[] = [{ productId: "p-1", unitPrice: 50, quantity: 2 }];

    const quote = calculateMockQuote({
      items,
      fulfillment: "PICKUP",
      zoneFee: 15,
      coupon: null,
      appliedCouponCode: null,
    });

    expect(quote.delivery_fee).toBe(0);
    expect(quote.total).toBe(100);
  });

  it("descarta respostas de cotação obsoletas com base no número de sequência", async () => {
    let currentSeq = 0;
    let finalAppliedQuoteTotal = 0;

    // Dispara requisição 1
    const seq1 = ++currentSeq;
    const responsePromise1 = new Promise<number>((resolve) =>
      setTimeout(() => resolve(150), 40),
    );

    // Usuário altera carrinho logo em seguida -> Dispara requisição 2
    const seq2 = ++currentSeq;
    const responsePromise2 = new Promise<number>((resolve) =>
      setTimeout(() => resolve(220), 10), // Chega mais rápido
    );

    const res2 = await responsePromise2;
    if (seq2 === currentSeq) {
      finalAppliedQuoteTotal = res2;
    }

    const res1 = await responsePromise1;
    // Quando seq1 chegar depois:
    if (seq1 === currentSeq) {
      finalAppliedQuoteTotal = res1;
    }

    expect(finalAppliedQuoteTotal).toBe(220);
  });

  it("detecta divergência de total esperado para exigir reconfirmação (PRICE_CHANGED)", () => {
    const quotedTotal = 100;
    const currentServerTotal = 110; // Preço subiu entre a cotação e a gravação

    function verifyPrice(expectedTotal: number, serverTotal: number) {
      if (Math.abs(expectedTotal - serverTotal) > 0.01) {
        return {
          code: "PRICE_CHANGED",
          error: "O total foi alterado durante a confirmação.",
          newTotal: serverTotal,
        };
      }
      return { code: "OK", total: serverTotal };
    }

    const check = verifyPrice(quotedTotal, currentServerTotal);
    expect(check.code).toBe("PRICE_CHANGED");
    expect(check.newTotal).toBe(110);
  });
});

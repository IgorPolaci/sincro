import { describe, expect, it } from "vitest";
import { cancelReceiptSchema, createReceiptSchema } from "./receipt-schema";

const unitId = "11111111-1111-4111-8111-111111111111";
const idemKey = "22222222-2222-4222-8222-222222222222";

const validPayload = {
  business_unit_id: unitId,
  idempotency_key: idemKey,
  customer_name: "Maria Silva",
  customer_document: "529.982.247-25",
  issued_on: "2026-12-07",
  city: "Maringá/PR",
  discount: 0,
  amount_in_words: "seiscentos e cinquenta reais",
  warranty_days: 90,
  warranty_text: "Garantia de 90 dias.",
  show_signatures: false,
  items: [
    {
      kind: "PHONE" as const,
      description: "Xiaomi Note 11",
      brand: "Xiaomi",
      model: "Note 11",
      imei1: "490154203237518",
      condition: "NEW" as const,
      quantity: 1,
      unit_price: 650,
      discount: 0,
    },
  ],
  payments: [{ method: "PIX" as const, amount: 650 }],
};

describe("receipt-schema", () => {
  it("accepts a valid phone receipt payload", () => {
    expect(createReceiptSchema.safeParse(validPayload).success).toBe(true);
  });

  it("blocks invalid Luhn IMEI and unbalanced payments", () => {
    const badImei = createReceiptSchema.safeParse({
      ...validPayload,
      items: [{ ...validPayload.items[0], imei1: "490154203237519" }],
    });
    expect(badImei.success).toBe(false);

    const unbalanced = createReceiptSchema.safeParse({
      ...validPayload,
      payments: [{ method: "PIX", amount: 600 }],
    });
    expect(unbalanced.success).toBe(false);
  });

  it("validates cancellation reason min length", () => {
    expect(cancelReceiptSchema.safeParse({ id: unitId, reason: "erro" }).success).toBe(false);
    expect(cancelReceiptSchema.safeParse({ id: unitId, reason: "Emitido com valor errado" }).success).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import { cancelSaleSchema, saleSchema } from "./sale";

const validPayload = {
  items: [{ product_id: "550e8400-e29b-41d4-a716-446655440000", quantity: 2 }],
  payments: [{ method: "PIX" as const, amount: 79.8 }],
};

describe("saleSchema", () => {
  it("normaliza ausência de cliente (null, undefined, string vazia ou espaços) para null", () => {
    expect(saleSchema.parse({ ...validPayload, customerId: null }).customerId).toBeNull();
    expect(saleSchema.parse({ ...validPayload, customerId: undefined }).customerId).toBeNull();
    expect(saleSchema.parse({ ...validPayload, customerId: "" }).customerId).toBeNull();
    expect(saleSchema.parse({ ...validPayload, customerId: "   " }).customerId).toBeNull();
    expect(saleSchema.parse(validPayload).customerId).toBeNull();
  });

  it("preserva customerId quando um UUID válido é informado", () => {
    const customerId = "e478f4d0-9ea1-4b99-b512-494d53b2977c";
    const parsed = saleSchema.parse({ ...validPayload, customerId });
    expect(parsed.customerId).toBe(customerId);
  });

  it("rejeita UUID inválido em customerId", () => {
    const parsed = saleSchema.safeParse({ ...validPayload, customerId: "uuid-invalido" });
    expect(parsed.success).toBe(false);
  });

  it("normaliza cashSessionId vazio para null no cancelamento", () => {
    const parsed = cancelSaleSchema.parse({
      saleId: "550e8400-e29b-41d4-a716-446655440000",
      reason: "Cliente desistiu da compra",
      cashSessionId: "",
    });
    expect(parsed.cashSessionId).toBeNull();
  });
});

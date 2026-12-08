import { describe, expect, it } from "vitest";
import {
  buildDefaultWarrantyText,
  buildReceiptBody,
  buildReceiptItemSummary,
  buildReceiptWhatsAppText,
  formatCustomerAddressSummary,
} from "./receipt-text";

describe("receipt-text", () => {
  it("builds the exact single phone receipt model", () => {
    const body = buildReceiptBody({
      customer_name: "Antonia Alice de Jesus Martins",
      customer_document: "00000000000",
      total: 650,
      amount_in_words: "seiscentos e cinquenta reais",
      issued_on: "2025-09-18",
      city: "Maringá/PR",
      items: [
        {
          kind: "PHONE",
          description: "Xiaomi Note 11",
          brand: "Xiaomi",
          model: "Note 11",
          ram: "4",
          storage: "128GB",
          color: "Preto",
          imei1: "490154203237518",
          imei2: "356938035643809",
          quantity: 1,
          unit_price: 650,
        },
      ],
    });

    expect(body.mode).toBe("SINGLE_PHONE");
    expect(body.customerNameUpper).toBe("ANTONIA ALICE DE JESUS MARTINS");
    expect(body.documentLabel).toBe("CPF");
    expect(body.documentFormatted).toBe("000.000.000-00");
    expect(body.totalFormatted).toBe("R$ 650,00");
    expect(body.cityAndDateLine).toBe("MARINGÁ, 18 DE SETEMBRO DE 2025");
    expect(body.singlePhone).toEqual({
      brand: "XIAOMI",
      model: "NOTE 11",
      memory: "128GB/4",
      color: "PRETO",
      imei1: "490154203237518",
      imei2: "356938035643809",
    });
  });

  it("builds numbered list for multiple items and summary", () => {
    const items = [
      { kind: "PHONE" as const, description: "iPhone 13", brand: "Apple", model: "iPhone 13", storage: "128GB", quantity: 1, unit_price: 2500 },
      { kind: "ACCESSORY" as const, description: "Película 3D", quantity: 1, unit_price: 40 },
    ];
    expect(buildReceiptItemSummary(items)).toBe("Apple iPhone 13 128GB + 1 item");

    const body = buildReceiptBody({
      customer_name: "João",
      total: 2540,
      amount_in_words: "dois mil quinhentos e quarenta reais",
      issued_on: "2026-12-07",
      city: "Maringá/PR",
      items,
    });
    expect(body.mode).toBe("MULTI_ITEM");
    expect(body.multiItems).toHaveLength(2);
    expect(body.multiItems?.[0].index).toBe(1);
  });

  it("builds warranty text with corrected ESTA and whatsapp summary without public link", () => {
    const warranty = buildDefaultWarrantyText(90);
    expect(warranty).toContain("ESTA GARANTIA INICIA-SE");
    expect(warranty).toContain("90 DIAS");
    expect(warranty).not.toContain("ESTÁ GARANTIA");
    expect(buildDefaultWarrantyText(0)).toBe("");

    const wa = buildReceiptWhatsAppText({
      number: "REC-2026-000001",
      customer_name: "Maria Silva",
      total: 650,
      warranty_days: 90,
      items: [{ kind: "PHONE", description: "Xiaomi Note 11", brand: "Xiaomi", model: "Note 11", quantity: 1, unit_price: 650 }],
    });
    expect(wa).toContain("REC-2026-000001");
    expect(wa).not.toContain("http");
  });

  it("formats customer address summary", () => {
    expect(
      formatCustomerAddressSummary({
        street: "Av. Kakogawa",
        number: "1334",
        neighborhood: "Zona 05",
        city: "Maringá",
        state: "PR",
        zip_code: "87025000",
      }),
    ).toBe("Av. Kakogawa, 1334 · Zona 05 — Maringá/PR — CEP 87025-000");
  });
});

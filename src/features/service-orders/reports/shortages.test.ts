import { describe, expect, it } from "vitest";
import { computeShortages, formatShoppingListText } from "./shortages";

describe("computeShortages", () => {
  const now = new Date("2026-12-06T15:00:00Z");

  it("omite peças com estoque suficiente, soma demanda de várias O.S. e sinaliza urgência", () => {
    const report = computeShortages({
      openOrders: [
        {
          id: "os1",
          number: "OS-101",
          customer_name: "Ana",
          status_code: "AGUARDANDO_PECA",
          status_entered_at: "2026-12-01T15:00:00Z", // 5d espera
          estimated_delivery_at: "2026-12-07T15:00:00Z", // < 3 dias -> urgente
          total: 400,
        },
        {
          id: "os2",
          number: "OS-102",
          customer_name: "Bruno",
          status_code: "AGUARDANDO_PECA",
          status_entered_at: "2026-12-04T15:00:00Z",
          estimated_delivery_at: "2026-12-15T15:00:00Z",
          total: 350,
        },
        {
          id: "os3",
          number: "OS-103",
          customer_name: "Clara",
          status_code: "AGUARDANDO_PECA",
          status_entered_at: "2026-12-03T15:00:00Z",
          estimated_delivery_at: null,
          total: 200,
        },
      ],
      pendingParts: [
        {
          service_order_id: "os1",
          product_id: "p-tela",
          product_name: "Tela iPhone 11",
          sku: "TL-11",
          quantity: 1,
          inventory_applied: false,
        },
        {
          service_order_id: "os2",
          product_id: "p-tela",
          product_name: "Tela iPhone 11",
          sku: "TL-11",
          quantity: 2,
          inventory_applied: false,
        },
        {
          service_order_id: "os2",
          product_id: "p-bat",
          product_name: "Bateria OK",
          sku: "BT-OK",
          quantity: 1,
          inventory_applied: false,
        },
      ],
      inventoryByProductId: new Map([
        ["p-tela", 1], // demanda 3 - estoque 1 = faltante 2
        ["p-bat", 5], // suficiente -> não aparece
      ]),
      now,
    });

    expect(report.items).toHaveLength(1);
    expect(report.items[0]).toMatchObject({
      productId: "p-tela",
      totalDemand: 3,
      currentStock: 1,
      shortage: 2,
      blockedOrdersCount: 2,
      blockedRevenueTotal: 750,
      oldestWaitingDays: 5,
      isUrgent: true,
    });

    expect(report.waitingWithoutParts.map((o) => o.id)).toEqual(["os3"]);
    expect(formatShoppingListText(report.items)).toBe("2x Tela iPhone 11 — SKU TL-11");
  });
});

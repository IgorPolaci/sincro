import { describe, expect, it } from "vitest";
import { computeProfit } from "./profit";

describe("computeProfit", () => {
  it("calcula O.S. sem peças com custo 0 e margem 100%, e evita divisão por zero em garantia", () => {
    const result = computeProfit([
      {
        service_order_id: "os1",
        number: "OS-1",
        customer_name: "Ana",
        equipment_name: "Notebook",
        equipment_type_name: "Notebook",
        assigned_technician_id: "t1",
        technician_name: "Carlos",
        delivered_at: "2026-12-03T15:00:00Z",
        revenue: 250,
        parts_cost: 0,
        services_descriptions: ["Formatação"],
      },
      {
        service_order_id: "os2",
        number: "OS-2",
        customer_name: "Bruno",
        equipment_name: "iPhone 12",
        equipment_type_name: "Smartphone",
        assigned_technician_id: "t1",
        technician_name: "Carlos",
        delivered_at: "2026-12-04T15:00:00Z",
        revenue: 0, // garantia sem cobrança
        parts_cost: 0,
        services_descriptions: ["Revisão em garantia"],
      },
      {
        service_order_id: "os3",
        number: "OS-3",
        customer_name: "Clara",
        equipment_name: "Galaxy A54",
        equipment_type_name: "Smartphone",
        assigned_technician_id: "t2",
        technician_name: "Marcos",
        delivered_at: "2026-12-05T15:00:00Z",
        revenue: 300,
        parts_cost: 350, // prejuízo
        services_descriptions: ["Troca de tela"],
      },
    ]);

    expect(result.orderCount).toBe(3);
    expect(result.totalRevenue).toBe(550);
    expect(result.totalPartsCost).toBe(350);
    expect(result.totalGrossProfit).toBe(200);
    expect(result.avgMarginPct).toBeCloseTo((200 / 550) * 100, 2);

    const os1 = result.topProfitable.find((o) => o.serviceOrderId === "os1")!;
    const os2 = result.topProfitable.find((o) => o.serviceOrderId === "os2")!;
    const os3 = result.leastProfitable[0];

    expect(os1.partsCost).toBe(0);
    expect(os1.marginPct).toBe(100);
    expect(os2.marginPct).toBeNull();
    expect(os3.serviceOrderId).toBe("os3");
    expect(os3.grossProfit).toBe(-50);
  });
});

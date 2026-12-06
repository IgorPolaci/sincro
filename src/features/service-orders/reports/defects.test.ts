import { describe, expect, it } from "vitest";
import {
  buildDefectsReport,
  coverageWeeks,
  normalizeModelKey,
  rankBy,
} from "./defects";

describe("defects report", () => {
  it("normaliza grafias de marca/modelo e ranqueia por frequência", () => {
    const a = normalizeModelKey("Apple", "iPhone 11 ");
    const b = normalizeModelKey("apple", "Iphone 11");
    expect(a.key).toBe(b.key);

    const ranked = rankBy(
      [{ k: "a" }, { k: "b" }, { k: "a" }, { k: "c" }, { k: "a" }],
      (item) => item.k,
      undefined,
      2,
    );
    expect(ranked).toHaveLength(2);
    expect(ranked[0]).toMatchObject({ key: "a", count: 3, pct: 60 });
  });

  it("calcula cobertura em semanas e trata estoque zero ou sem cadastro", () => {
    expect(coverageWeeks(0, 2)).toBe(0);
    expect(coverageWeeks(10, 2)).toBe(5);
    expect(coverageWeeks(10, 0)).toBeNull();
  });

  it("agrupa modelos equivalentes, exclui canceladas e sinaliza Repor/Excesso", () => {
    const report = buildDefectsReport({
      orders: [
        {
          id: "1",
          reported_defect: "Tela quebrada",
          brand_name: "Apple",
          model_name: "Iphone 11",
          equipment_name: "Celular",
          status_code: "SERVICO_INICIADO",
        },
        {
          id: "2",
          reported_defect: "Touch não funciona na tela",
          brand_name: "apple",
          model_name: "iPhone 11 ",
          equipment_name: "Celular",
          status_code: "FATURADO",
        },
        {
          id: "3",
          reported_defect: "Não liga",
          brand_name: "Samsung",
          model_name: "A54",
          equipment_name: "Celular",
          status_code: "CANCELADO", // excluída
        },
      ],
      parts: [
        { product_id: "p1", product_name: "Tela iPhone 11", sku: "TL-11", quantity: 4 },
        { product_id: "p2", product_name: "Bateria A54", sku: "BT-54", quantity: 1 },
      ],
      inventoryByProductId: new Map([
        ["p1", 0], // sem estoque -> cobertura 0 (< 2w -> Repor)
        ["p2", 20], // 20 / 0.5 = 40 sem (> 12w -> Excesso)
      ]),
      periodWeeks: 2,
    });

    expect(report.totalOrders).toBe(2);
    expect(report.topModels).toHaveLength(1);
    expect(report.topModels[0].count).toBe(2);
    expect(report.modelDefectCross[0]).toMatchObject({
      modelCount: 2,
      topDefectLabel: "Tela / Display",
      topDefectCount: 2,
    });

    const p1 = report.partsUsage.find((p) => p.productId === "p1")!;
    const p2 = report.partsUsage.find((p) => p.productId === "p2")!;
    expect(p1.coverageWeeks).toBe(0);
    expect(p1.status).toBe("repor");
    expect(p2.coverageWeeks).toBe(40);
    expect(p2.status).toBe("excesso");
  });
});

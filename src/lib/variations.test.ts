import { describe, expect, it } from "vitest";
import {
  computeVariablePricing,
  formatVariationAvailability,
  pluralizeVariationAttribute,
  type CatalogVariation,
} from "./variations";

function makeVar(
  id: string,
  value: string,
  price: number,
  available: number,
  active = true,
): CatalogVariation {
  return { id, product_id: `prod-${id}`, sku: `SKU-${id}`, attribute_value: value, price, available, active };
}

describe("variations helper", () => {
  it("pluralizes Portuguese attribute names accurately", () => {
    expect(pluralizeVariationAttribute("Sabor")).toBe("sabores");
    expect(pluralizeVariationAttribute("Cor")).toBe("cores");
    expect(pluralizeVariationAttribute("Tamanho")).toBe("tamanhos");
    expect(pluralizeVariationAttribute("Modelo")).toBe("modelos");
    expect(pluralizeVariationAttribute("Voltagem")).toBe("voltagens");
  });

  it("formats singular, plural, and sold-out availability labels", () => {
    expect(formatVariationAvailability("Sabor", 2)).toBe("2 sabores disponíveis");
    expect(formatVariationAvailability("Sabor", 1)).toBe("1 sabor disponível");
    expect(formatVariationAvailability("Sabor", 0)).toBe("Esgotado");
    expect(formatVariationAvailability("Cor", 3)).toBe("3 cores disponíveis");
  });

  it("handles Suco 500 ml (4 Laranja, 2 Uva, 0 Manga) and updates when reserved", () => {
    const suco = [
      makeVar("1", "Laranja", 9.9, 4),
      makeVar("2", "Uva", 9.9, 2),
      makeVar("3", "Manga", 9.9, 0),
    ];

    const initial = computeVariablePricing(suco);
    expect(initial.buyableCount).toBe(2);
    expect(initial.totalAvailable).toBe(6);
    expect(initial.hasPriceRange).toBe(false);
    expect(initial.minBuyablePrice).toBe(9.9);
    expect(formatVariationAvailability("Sabor", initial.buyableCount)).toBe("2 sabores disponíveis");

    // Reserve all 2 Uvas -> drops to 1 sabor disponível
    const afterReserve = computeVariablePricing([
      makeVar("1", "Laranja", 9.9, 4),
      makeVar("2", "Uva", 9.9, 0),
      makeVar("3", "Manga", 9.9, 0),
    ]);
    expect(afterReserve.buyableCount).toBe(1);
    expect(formatVariationAvailability("Sabor", afterReserve.buyableCount)).toBe("1 sabor disponível");
  });

  it("computes 'A partir de' range and recalculates min price when cheapest variation sells out", () => {
    const priced = [
      makeVar("1", "Laranja", 8.5, 1),
      makeVar("2", "Uva", 11.0, 3),
      makeVar("3", "Limão", 7.0, 0), // already sold out, must NOT pull min price down
    ];
    const p1 = computeVariablePricing(priced);
    expect(p1.hasPriceRange).toBe(true);
    expect(p1.minBuyablePrice).toBe(8.5);

    // Cheapest in-stock (Laranja 8.50) sells out -> only Uva (11.00) left, single price without range
    const p2 = computeVariablePricing([
      makeVar("1", "Laranja", 8.5, 0),
      makeVar("2", "Uva", 11.0, 3),
      makeVar("3", "Limão", 7.0, 0),
    ]);
    expect(p2.hasPriceRange).toBe(false);
    expect(p2.minBuyablePrice).toBe(11.0);
  });
});

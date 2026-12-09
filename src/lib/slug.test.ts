import { describe, expect, it } from "vitest";
import {
  PRODUCT_SLUG_MAX_LENGTH,
  PRODUCT_SLUG_MIN_LENGTH,
  isValidProductSlug,
  normalizeProductSlug,
  suggestProductSlug,
} from "./slug";

describe("normalização e sugestão de slug de produto", () => {
  it("normaliza o exemplo obrigatório removendo acentos, barras e espaços", () => {
    expect(normalizeProductSlug("Cabo USB-C / Áudio 2 m")).toBe("cabo-usb-c-audio-2-m");
  });

  it("converte maiúsculas, remove acentos diversos e retira hífens das pontas", () => {
    expect(normalizeProductSlug("  --- Combo Família & Açúcar (500g)! --- ")).toBe("combo-familia-acucar-500g");
    expect(normalizeProductSlug("Película 3D — iPhone 15 Pro")).toBe("pelicula-3d-iphone-15-pro");
  });

  it("sugere a partir do nome comercial e usa o nome do produto como alternativa", () => {
    expect(suggestProductSlug("Cabo Áudio Premium", "Cabo Interno")).toBe("cabo-audio-premium");
    expect(suggestProductSlug("   ", "Cabo USB-C / Áudio 2 m")).toBe("cabo-usb-c-audio-2-m");
    expect(suggestProductSlug(undefined, "Produto Teste")).toBe("produto-teste");
  });

  it("aplica os limites de 2 a 180 caracteres e rejeita valores inviáveis", () => {
    expect(isValidProductSlug("ab")).toBe(true);
    expect(isValidProductSlug("a".repeat(PRODUCT_SLUG_MIN_LENGTH))).toBe(true);
    expect(isValidProductSlug("a".repeat(PRODUCT_SLUG_MAX_LENGTH))).toBe(true);
    expect(isValidProductSlug("a".repeat(PRODUCT_SLUG_MAX_LENGTH + 1))).toBe(false);

    expect(isValidProductSlug(normalizeProductSlug(""))).toBe(false);
    expect(isValidProductSlug(normalizeProductSlug("!!!"))).toBe(false);
    expect(isValidProductSlug(normalizeProductSlug("a"))).toBe(false);
    expect(isValidProductSlug(normalizeProductSlug("---"))).toBe(false);
  });

  it("trunca sugestão longa em até 180 caracteres sem terminar em hífen", () => {
    const longName = `${"cabo-".repeat(40)}final`;
    const suggested = suggestProductSlug(longName);
    expect(suggested.length).toBeLessThanOrEqual(PRODUCT_SLUG_MAX_LENGTH);
    expect(suggested.endsWith("-")).toBe(false);
    expect(isValidProductSlug(suggested)).toBe(true);
  });
});

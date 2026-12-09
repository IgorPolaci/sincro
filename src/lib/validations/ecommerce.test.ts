import { describe, expect, it } from "vitest";
import {
  createEcommerceProductSchema,
  ecommerceProductSchema,
  ecommerceSuggestionSchema,
  extractZodFieldErrors,
  hasStorefrontConfiguration,
  optionGroupSchema,
  storeAssetSchema,
} from "./ecommerce";

const product = {
  listingId: "7bd9f55a-e470-4414-b2c1-4eb19a7d261c",
  displayName: "Combo família",
  slug: "combo-familia",
  categoryId: "",
  shortDescription: "",
  description: "",
  onlinePrice: "50",
  promotionalPrice: "40",
  promotionStartsAt: "",
  promotionEndsAt: "",
  maxPerOrder: "5",
  sortOrder: "0",
  seoTitle: "",
  seoDescription: "",
  isPublished: true,
  isFeatured: false,
  availableForDelivery: true,
  availableForPickup: true,
};

const minimalInternalInput = {
  name: "Cabo USB-C / Áudio 2 m",
  sku: "CABO-USBC-01",
  barcode: "0078912345678",
  location: "Prateleira B2",
  isAccessory: true,
  internalDescription: "Uso interno e PDV",
  costPrice: "15",
  salePrice: "39.9",
  minimumStock: "3",
  unit: "UN",
  displayName: "",
  slug: "",
  categoryId: "",
  onlinePrice: "",
  promotionalPrice: "",
  maxPerOrder: "",
  shortDescription: "",
  description: "",
  seoTitle: "",
  seoDescription: "",
  isPublished: false,
  isFeatured: false,
};

describe("validação do e-commerce", () => {
  it("aceita uma publicação comercial válida", () =>
    expect(ecommerceProductSchema.safeParse(product).success).toBe(true));

  it("rejeita promoção acima do preço normal apontando o campo promotionalPrice", () => {
    const parsed = ecommerceProductSchema.safeParse({ ...product, promotionalPrice: "60" });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const { fieldErrors } = extractZodFieldErrors(parsed.error);
      expect(fieldErrors.promotionalPrice).toContain("não pode superar");
    }
  });

  it("normaliza espaços e acentos apenas no slug sem alterar nomes, SKU ou SEO", () => {
    const parsed = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      isPublished: true,
      displayName: "Cabo USB-C / Áudio 2 m",
      slug: "  Cabo USB-C / Áudio 2 m  ",
      onlinePrice: "44.9",
      seoTitle: "Cabo Áudio Original USB-C",
      seoDescription: "Descrição SEO preservada com acentos!",
      description: "Descrição pública detalhada para o site.",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.slug).toBe("cabo-usb-c-audio-2-m");
      expect(parsed.data.name).toBe("Cabo USB-C / Áudio 2 m");
      expect(parsed.data.displayName).toBe("Cabo USB-C / Áudio 2 m");
      expect(parsed.data.sku).toBe("CABO-USBC-01");
      expect(parsed.data.barcode).toBe("0078912345678");
      expect(parsed.data.seoTitle).toBe("Cabo Áudio Original USB-C");
      expect(parsed.data.seoDescription).toBe("Descrição SEO preservada com acentos!");
      expect(parsed.data.internalDescription).toBe("Uso interno e PDV");
      expect(parsed.data.description).toBe("Descrição pública detalhada para o site.");
    }
  });

  it("normaliza slug na edição e gera a partir do nome exibido quando vazio", () => {
    const withSpaces = ecommerceProductSchema.safeParse({ ...product, slug: "Combo Família" });
    expect(withSpaces.success).toBe(true);
    if (withSpaces.success) {
      expect(withSpaces.data.slug).toBe("combo-familia");
    }

    const emptySlug = ecommerceProductSchema.safeParse({ ...product, slug: "   " });
    expect(emptySlug.success).toBe(true);
    if (emptySlug.success) {
      expect(emptySlug.data.slug).toBe("combo-familia");
    }
  });

  it("rejeita slug inviável com erro específico no campo slug", () => {
    const tooShort = ecommerceProductSchema.safeParse({ ...product, slug: "!!!" });
    expect(tooShort.success).toBe(false);
    if (!tooShort.success) {
      const { fieldErrors } = extractZodFieldErrors(tooShort.error);
      expect(fieldErrors.slug).toBeDefined();
    }

    const tooLong = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      isPublished: true,
      displayName: "Produto Longo",
      onlinePrice: "20",
      slug: "a".repeat(181),
    });
    expect(tooLong.success).toBe(false);
    if (!tooLong.success) {
      const { fieldErrors } = extractZodFieldErrors(tooLong.error);
      expect(fieldErrors.slug).toContain("180");
    }
  });

  it("aceita cadastro interno mínimo com publicação desmarcada sem exigir campos da vitrine", () => {
    const parsed = createEcommerceProductSchema.safeParse(minimalInternalInput);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.isPublished).toBe(false);
      expect(parsed.data.onlinePrice).toBeNull();
      expect(parsed.data.displayName).toBeNull();
      expect(hasStorefrontConfiguration(parsed.data)).toBe(false);
    }
  });

  it("exige nome comercial, slug válido e preço online ao publicar no site", () => {
    const parsed = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      name: "***",
      isPublished: true,
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const { fieldErrors } = extractZodFieldErrors(parsed.error);
      expect(fieldErrors.displayName).toBeDefined();
      expect(fieldErrors.onlinePrice).toBeDefined();
      expect(fieldErrors.slug).toBeDefined();
    }
  });

  it("valida limites independentes de descrição interna (2.000) e pública (5.000)", () => {
    const valid = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      internalDescription: "a".repeat(2000),
      description: "b".repeat(5000),
    });
    expect(valid.success).toBe(true);

    const invalidInternal = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      internalDescription: "a".repeat(2001),
    });
    expect(invalidInternal.success).toBe(false);

    const invalidPublic = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      description: "b".repeat(5001),
    });
    expect(invalidPublic.success).toBe(false);
  });

  it("rejeita limite por pedido menor ou igual a zero", () => {
    const parsed = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      maxPerOrder: "0",
    });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const { fieldErrors } = extractZodFieldErrors(parsed.error);
      expect(fieldErrors.maxPerOrder).toContain("maior que zero");
    }
  });

  it("rejeita grupo cujo mínimo supera o máximo", () =>
    expect(
      optionGroupSchema.safeParse({
        listingId: product.listingId,
        name: "Sabores",
        minimumSelections: "2",
        maximumSelections: "1",
        position: "0",
      }).success,
    ).toBe(false));

  it("aceita somente os tipos previstos de imagem da loja", () => {
    expect(storeAssetSchema.safeParse({ assetType: "LOGO", storagePath: "org/unit/store/logo.webp" }).success).toBe(
      true,
    );
    expect(storeAssetSchema.safeParse({ assetType: "AVATAR", storagePath: "org/unit/store/logo.webp" }).success).toBe(
      false,
    );
  });

  it("impede que um produto sugira a si próprio", () =>
    expect(
      ecommerceSuggestionSchema.safeParse({
        listingId: product.listingId,
        suggestedListingId: product.listingId,
        active: true,
      }).success,
    ).toBe(false));

  it("valida estoque inicial opcional (padrão 0) e rejeita quantidade negativa", () => {
    const withDefault = createEcommerceProductSchema.safeParse(minimalInternalInput);
    expect(withDefault.success).toBe(true);
    if (withDefault.success) {
      expect(withDefault.data.initialStock).toBe(0);
    }

    const withPositive = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      initialStock: "12.5",
    });
    expect(withPositive.success).toBe(true);
    if (withPositive.success) {
      expect(withPositive.data.initialStock).toBe(12.5);
    }

    const negative = createEcommerceProductSchema.safeParse({
      ...minimalInternalInput,
      initialStock: "-1",
    });
    expect(negative.success).toBe(false);
    if (!negative.success) {
      expect(extractZodFieldErrors(negative.error).fieldErrors.initialStock).toContain("negativo");
    }
  });
});

import { z } from "zod";
import {
  PRODUCT_SLUG_MAX_LENGTH,
  PRODUCT_SLUG_MIN_LENGTH,
  isValidProductSlug,
  normalizeProductSlug,
  suggestProductSlug,
} from "@/lib/slug";

export type FieldErrors = Record<string, string>;

function emptyToUndefined(value: unknown): unknown {
  if (value === null || value === undefined) return undefined;
  if (typeof value === "string" && value.trim() === "") return undefined;
  return value;
}

const optionalMoney = z.preprocess(
  (value) => (value === null || value === undefined || value === "" ? null : value),
  z
    .union([
      z.null(),
      z.coerce
        .number({ error: "Informe um valor numérico válido." })
        .min(0, "O valor não pode ser negativo.")
        .max(999999999, "Valor acima do limite permitido."),
    ])
    .transform((value) => (value === null ? null : value)),
);

const optionalPositiveQuantity = z.preprocess(
  (value) => (value === null || value === undefined || value === "" ? null : value),
  z
    .union([
      z.null(),
      z.coerce
        .number({ error: "Informe uma quantidade numérica válida." })
        .positive("O limite por pedido deve ser maior que zero.")
        .max(999999999, "Quantidade acima do limite permitido."),
    ])
    .transform((value) => (value === null ? null : value)),
);

const requiredMoney = (label: string) =>
  z.preprocess(
    (value) => (value === null || value === undefined || value === "" ? Number.NaN : value),
    z.coerce
      .number({ error: `Informe um valor numérico válido para ${label}.` })
      .refine((n) => !Number.isNaN(n), `Informe ${label}.`)
      .min(0, `${label.charAt(0).toUpperCase() + label.slice(1)} não pode ser negativo.`)
      .max(999999999, `${label.charAt(0).toUpperCase() + label.slice(1)} acima do limite permitido.`),
  );

const optionalDateTime = z.preprocess(
  (value) => (value === null || value === undefined ? "" : value),
  z
    .union([z.iso.datetime({ local: true, error: "Informe data e hora válidas." }), z.literal("")])
    .optional()
    .transform((value) => value || null),
);

function optionalTrimmedText(max: number, label: string) {
  return z.preprocess(
    (value) => (value === null || value === undefined ? "" : value),
    z
      .string({ error: `Informe um texto válido para ${label}.` })
      .trim()
      .max(max, `O campo ${label} deve ter no máximo ${max} caracteres.`)
      .transform((value) => (value === "" ? null : value)),
  );
}

const optionalUuid = z.preprocess(
  (value) => (value === null || value === undefined ? "" : value),
  z
    .union([z.uuid("Selecione uma opção válida."), z.literal("")])
    .optional()
    .transform((value) => value || null),
);

function resolveProductSlug(options: {
  rawSlug: string;
  displayName?: string | null;
  name?: string | null;
  required: boolean;
}): { ok: true; slug: string | null } | { ok: false; message: string } {
  const trimmedRaw = options.rawSlug.trim();
  if (trimmedRaw !== "") {
    const normalized = normalizeProductSlug(trimmedRaw);
    if (normalized.length > PRODUCT_SLUG_MAX_LENGTH) {
      return {
        ok: false,
        message: `O endereço (slug) deve ter no máximo ${PRODUCT_SLUG_MAX_LENGTH} caracteres após normalização. Reduza o texto informado.`,
      };
    }
    if (!isValidProductSlug(normalized)) {
      return {
        ok: false,
        message:
          "Endereço (slug) inválido: informe ao menos 2 letras ou números. Espaços e acentos são convertidos em hífens automaticamente.",
      };
    }
    return { ok: true, slug: normalized };
  }

  const generated = suggestProductSlug(options.displayName, options.name);
  if (isValidProductSlug(generated)) {
    return { ok: true, slug: generated };
  }

  if (options.required) {
    return {
      ok: false,
      message:
        "Não foi possível gerar o endereço (slug) pelo nome. Informe ao menos 2 letras ou números no endereço.",
    };
  }

  return { ok: true, slug: null };
}

export const ecommerceProductSchema = z
  .object({
    listingId: z.uuid("Produto da loja inválido."),
    displayName: z
      .string({ error: "Informe o nome exibido." })
      .trim()
      .min(2, "O nome exibido deve ter pelo menos 2 caracteres.")
      .max(180, "O nome exibido deve ter no máximo 180 caracteres."),
    slug: z.preprocess((v) => (v === null || v === undefined ? "" : String(v)), z.string()),
    categoryId: optionalUuid,
    shortDescription: optionalTrimmedText(300, "descrição curta"),
    description: optionalTrimmedText(5000, "descrição completa"),
    onlinePrice: optionalMoney,
    promotionalPrice: optionalMoney,
    promotionStartsAt: optionalDateTime,
    promotionEndsAt: optionalDateTime,
    maxPerOrder: optionalPositiveQuantity,
    sortOrder: z.coerce
      .number({ error: "Informe um número inteiro para a ordem de exibição." })
      .int("A ordem de exibição deve ser um número inteiro.")
      .min(-9999, "Ordem mínima é -9999.")
      .max(9999, "Ordem máxima é 9999."),
    seoTitle: optionalTrimmedText(70, "título SEO"),
    seoDescription: optionalTrimmedText(170, "descrição SEO"),
    isPublished: z.boolean(),
    isFeatured: z.boolean(),
    availableForDelivery: z.boolean(),
    availableForPickup: z.boolean(),
  })
  .superRefine((value, context) => {
    const slugResult = resolveProductSlug({
      rawSlug: value.slug,
      displayName: value.displayName,
      required: true,
    });
    if (!slugResult.ok) {
      context.addIssue({ code: "custom", path: ["slug"], message: slugResult.message });
    }
    if (value.onlinePrice !== null && value.promotionalPrice !== null && value.promotionalPrice > value.onlinePrice) {
      context.addIssue({
        code: "custom",
        path: ["promotionalPrice"],
        message: "O preço promocional não pode superar o preço online.",
      });
    }
    if (value.promotionStartsAt && value.promotionEndsAt && value.promotionStartsAt >= value.promotionEndsAt) {
      context.addIssue({
        code: "custom",
        path: ["promotionEndsAt"],
        message: "O término da promoção deve ser posterior ao início.",
      });
    }
  })
  .transform((value) => {
    const slugResult = resolveProductSlug({
      rawSlug: value.slug,
      displayName: value.displayName,
      required: true,
    });
    return {
      ...value,
      slug: slugResult.ok && slugResult.slug ? slugResult.slug : normalizeProductSlug(value.slug),
    };
  });

export const productVariationInputSchema = z.object({
  id: optionalUuid.optional(),
  existingProductId: optionalUuid.optional(),
  attributeValue: z
    .string({ error: "Informe o valor da variação." })
    .trim()
    .min(1, "Informe o valor da variação.")
    .max(80, "O valor da variação deve ter no máximo 80 caracteres."),
  sku: z.preprocess(
    (value) => (value === null || value === undefined ? "" : String(value)),
    z.string().trim().max(60, "O SKU da variação deve ter no máximo 60 caracteres."),
  ),
  barcode: optionalTrimmedText(80, "código de barras da variação"),
  priceOverride: optionalMoney,
  minimumStock: z.preprocess(
    (value) => (value === null || value === undefined || value === "" ? 0 : value),
    z.coerce
      .number({ error: "Informe um estoque mínimo válido." })
      .min(0, "O estoque mínimo não pode ser negativo.")
      .max(999999999, "Estoque mínimo acima do limite permitido."),
  ),
  initialStock: z.preprocess(
    (value) => (value === null || value === undefined || value === "" ? 0 : value),
    z.coerce
      .number({ error: "Informe um estoque inicial válido." })
      .min(0, "O estoque inicial não pode ser negativo.")
      .max(999999999, "Estoque inicial acima do limite permitido."),
  ),
  allocatedStock: z.preprocess(
    (value) => (value === null || value === undefined || value === "" ? 0 : value),
    z.coerce
      .number({ error: "Informe uma quantidade válida para distribuir." })
      .min(0, "A quantidade distribuída não pode ser negativa.")
      .max(999999999, "Quantidade acima do limite permitido."),
  ).optional().default(0),
  active: z.boolean().optional().default(true),
});

export type ProductVariationInput = z.output<typeof productVariationInputSchema>;

function validateVariationsCollection(
  variations: ProductVariationInput[],
  context: z.RefinementCtx,
  requireSkuWhenNew: boolean,
) {
  if (variations.length === 0) {
    context.addIssue({
      code: "custom",
      path: ["variations"],
      message: "Cadastre pelo menos uma variação.",
    });
    return;
  }

  const seenValues = new Set<string>();
  const seenSkus = new Set<string>();
  const seenLinked = new Set<string>();

  variations.forEach((row, index) => {
    const valKey = row.attributeValue.trim().toLowerCase();
    if (seenValues.has(valKey)) {
      context.addIssue({
        code: "custom",
        path: ["variations", index, "attributeValue"],
        message: "Os valores das variações não podem repetir.",
      });
    }
    seenValues.add(valKey);

    if (row.existingProductId) {
      if (seenLinked.has(row.existingProductId)) {
        context.addIssue({
          code: "custom",
          path: ["variations", index, "existingProductId"],
          message: "Este SKU já foi selecionado em outra linha.",
        });
      }
      seenLinked.add(row.existingProductId);
    } else if (requireSkuWhenNew && !row.id && row.sku.trim().length < 1) {
      context.addIssue({
        code: "custom",
        path: ["variations", index, "sku"],
        message: "Informe o SKU da variação.",
      });
    } else if (row.sku.trim()) {
      const skuKey = row.sku.trim().toLowerCase();
      if (seenSkus.has(skuKey)) {
        context.addIssue({
          code: "custom",
          path: ["variations", index, "sku"],
          message: "Os SKUs das variações devem ser únicos.",
        });
      }
      seenSkus.add(skuKey);
    }
  });
}

export const createEcommerceProductSchema = z
  .object({
    name: z
      .string({ error: "Informe o nome do produto." })
      .trim()
      .min(3, "O nome do produto deve ter pelo menos 3 caracteres.")
      .max(180, "O nome do produto deve ter no máximo 180 caracteres."),
    sku: z
      .string({ error: "Informe o SKU." })
      .trim()
      .min(1, "Informe o SKU do produto.")
      .max(60, "O SKU deve ter no máximo 60 caracteres."),
    barcode: optionalTrimmedText(80, "código de barras"),
    location: optionalTrimmedText(80, "localização"),
    isAccessory: z.boolean().optional().default(false),
    internalDescription: optionalTrimmedText(2000, "descrição interna"),
    costPrice: requiredMoney("preço de custo"),
    salePrice: requiredMoney("preço de venda"),
    minimumStock: requiredMoney("estoque mínimo"),
    initialStock: z.preprocess(
      (value) => (value === null || value === undefined || value === "" ? 0 : value),
      z.coerce
        .number({ error: "Informe um valor numérico válido para estoque inicial." })
        .min(0, "O estoque inicial não pode ser negativo.")
        .max(999999999, "Estoque inicial acima do limite permitido."),
    ),
    unit: z
      .string({ error: "Informe a unidade de medida." })
      .trim()
      .min(1, "Informe a unidade de medida (ex.: UN, CX, KG).")
      .max(10, "A unidade de medida deve ter no máximo 10 caracteres."),
    clientRequestId: z.preprocess(emptyToUndefined, z.uuid().optional()),
    hasVariations: z.boolean().optional().default(false),
    variationAttributeName: optionalTrimmedText(60, "atributo da variação"),
    variations: z.array(productVariationInputSchema).optional().default([]),
    isPublished: z.boolean().optional().default(false),
    isFeatured: z.boolean().optional().default(false),
    displayName: optionalTrimmedText(180, "nome comercial"),
    slug: z.preprocess((v) => (v === null || v === undefined ? "" : String(v)), z.string()),
    categoryId: optionalUuid,
    onlinePrice: optionalMoney,
    promotionalPrice: optionalMoney,
    maxPerOrder: optionalPositiveQuantity,
    shortDescription: optionalTrimmedText(300, "descrição curta"),
    description: optionalTrimmedText(5000, "descrição pública"),
    seoTitle: optionalTrimmedText(70, "título SEO"),
    seoDescription: optionalTrimmedText(170, "descrição SEO"),
  })
  .superRefine((value, context) => {
    if (value.hasVariations) {
      if (!value.variationAttributeName || value.variationAttributeName.length < 2) {
        context.addIssue({
          code: "custom",
          path: ["variationAttributeName"],
          message: "Informe o atributo das variações (ex.: Sabor, Cor ou Tamanho).",
        });
      }
      validateVariationsCollection(value.variations, context, true);
      if (value.isPublished && !value.variations.some((item) => item.active)) {
        context.addIssue({
          code: "custom",
          path: ["variations"],
          message: "Ative pelo menos uma variação para publicar no site.",
        });
      }
      const parentSku = value.sku.trim().toLowerCase();
      value.variations.forEach((row, index) => {
        if (!row.existingProductId && row.sku.trim().toLowerCase() === parentSku) {
          context.addIssue({
            code: "custom",
            path: ["variations", index, "sku"],
            message: "O SKU da variação não pode ser igual ao SKU do produto principal.",
          });
        }
      });
    }
    if (value.displayName !== null && value.displayName.length < 2) {
      context.addIssue({
        code: "custom",
        path: ["displayName"],
        message: "O nome comercial deve ter pelo menos 2 caracteres.",
      });
    }

    if (value.isPublished && (!value.displayName || value.displayName.length < 2)) {
      context.addIssue({
        code: "custom",
        path: ["displayName"],
        message: "Informe o nome comercial (mínimo 2 caracteres) para publicar no site.",
      });
    }

    if (value.isPublished && value.onlinePrice === null) {
      context.addIssue({
        code: "custom",
        path: ["onlinePrice"],
        message: "Informe o preço online para publicar o produto no site.",
      });
    }

    const slugResult = resolveProductSlug({
      rawSlug: value.slug,
      displayName: value.displayName,
      name: value.name,
      required: value.isPublished,
    });
    if (!slugResult.ok) {
      context.addIssue({
        code: "custom",
        path: ["slug"],
        message: slugResult.message,
      });
    }

    const referencePrice = value.onlinePrice ?? value.salePrice;
    if (value.promotionalPrice !== null && value.promotionalPrice > referencePrice) {
      context.addIssue({
        code: "custom",
        path: ["promotionalPrice"],
        message:
          value.onlinePrice !== null
            ? "O preço promocional não pode superar o preço online."
            : "O preço promocional não pode superar o preço de venda.",
      });
    }
  })
  .transform((value) => {
    const hasExplicitSlug = value.slug.trim() !== "";
    const slugResult = resolveProductSlug({
      rawSlug: value.slug,
      displayName: value.displayName,
      name: value.name,
      required: value.isPublished,
    });
    return {
      ...value,
      hasExplicitSlug,
      slug: slugResult.ok ? slugResult.slug : null,
    };
  });

export type CreateEcommerceProductParsed = z.output<typeof createEcommerceProductSchema>;

/**
 * Indica se a requisição tenta publicar ou configurar campos exclusivos da vitrine online.
 * Usado para exigir a permissão `delivery.manage` no servidor.
 */
export function hasStorefrontConfiguration(value: {
  isPublished: boolean;
  isFeatured: boolean;
  hasVariations?: boolean;
  displayName: string | null;
  hasExplicitSlug?: boolean;
  slug: string | null;
  categoryId: string | null;
  onlinePrice: number | null;
  promotionalPrice: number | null;
  maxPerOrder: number | null;
  shortDescription: string | null;
  description: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
}): boolean {
  return Boolean(
    value.isPublished ||
      value.isFeatured ||
      value.hasVariations ||
      value.displayName ||
      (value.hasExplicitSlug ?? Boolean(value.slug)) ||
      value.categoryId ||
      value.onlinePrice !== null ||
      value.promotionalPrice !== null ||
      value.maxPerOrder !== null ||
      value.shortDescription ||
      value.description ||
      value.seoTitle ||
      value.seoDescription,
  );
}

export const updateStoreProductSchema = z
  .object({
    productId: z.uuid("Produto inválido."),
    name: z.string().trim().min(3, "Informe ao menos 3 caracteres para o nome.").max(180),
    sku: z.string().trim().min(1, "Informe o SKU.").max(60),
    barcode: optionalTrimmedText(80, "código de barras"),
    location: optionalTrimmedText(80, "localização"),
    isAccessory: z.boolean().optional().default(false),
    internalDescription: optionalTrimmedText(2000, "descrição interna"),
    costPrice: requiredMoney("preço de custo"),
    salePrice: requiredMoney("preço de venda"),
    minimumStock: requiredMoney("estoque mínimo"),
    unit: z.string().trim().min(1, "Informe a unidade de medida.").max(10),
    active: z.boolean().optional().default(true),
    categoryId: optionalUuid,
    hasVariations: z.boolean().optional().default(false),
    variationAttributeName: optionalTrimmedText(60, "atributo da variação"),
    variations: z.array(productVariationInputSchema).optional(),
  })
  .superRefine((value, context) => {
    if (value.hasVariations && value.variations) {
      if (!value.variationAttributeName || value.variationAttributeName.length < 2) {
        context.addIssue({
          code: "custom",
          path: ["variationAttributeName"],
          message: "Informe o atributo das variações.",
        });
      }
      validateVariationsCollection(value.variations, context, true);
    }
  });

export const convertToVariationsSchema = z
  .object({
    productId: z.uuid("Produto inválido."),
    variationAttributeName: z
      .string({ error: "Informe o atributo das variações." })
      .trim()
      .min(2, "O atributo deve ter pelo menos 2 caracteres.")
      .max(60, "O atributo deve ter no máximo 60 caracteres."),
    variations: z.array(productVariationInputSchema).min(1, "Adicione ao menos uma variação."),
  })
  .superRefine((value, context) => {
    validateVariationsCollection(value.variations, context, true);
  });

export function extractZodFieldErrors(error: z.ZodError): { error: string; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {};
  for (const issue of error.issues) {
    const key = typeof issue.path[0] === "string" ? issue.path[0] : "_form";
    if (!fieldErrors[key]) {
      fieldErrors[key] = issue.message;
    }
  }
  const firstMessage = error.issues[0]?.message ?? "Revise os campos destacados.";
  return { error: firstMessage, fieldErrors };
}

export const ecommerceCategorySchema = z.object({
  name: z.string().trim().min(2, "Informe ao menos 2 caracteres para a categoria.").max(100),
  description: z.string().trim().max(500).optional(),
});
export const updateCategorySchema = z.object({
  categoryId: z.uuid("Categoria inválida."),
  name: z.string().trim().min(2, "Informe ao menos 2 caracteres para a categoria.").max(100),
  description: z.string().trim().max(500).optional(),
});
export const deleteCategorySchema = z
  .object({
    categoryId: z.uuid("Categoria inválida."),
    mode: z.enum(["REASSIGN", "UNLINK"]),
    reassignCategoryId: optionalUuid,
  })
  .superRefine((value, context) => {
    if (value.mode === "REASSIGN" && !value.reassignCategoryId) {
      context.addIssue({
        code: "custom",
        path: ["reassignCategoryId"],
        message: "Selecione a categoria de destino para reatribuir os produtos.",
      });
    }
  });
export const optionGroupSchema = z
  .object({
    listingId: z.uuid(),
    name: z.string().trim().min(2).max(100),
    minimumSelections: z.coerce.number().int().min(0).max(20),
    maximumSelections: z.coerce.number().int().min(1).max(20),
    position: z.coerce.number().int().min(0).max(999),
  })
  .refine((value) => value.maximumSelections >= value.minimumSelections, {
    message: "O máximo deve ser maior ou igual ao mínimo.",
  });
export const updateOptionGroupSchema = z
  .object({
    groupId: z.uuid("Grupo inválido."),
    name: z.string().trim().min(1, "Informe o nome do grupo.").max(80),
    minimumSelections: z.coerce.number().int().min(0).max(20),
    maximumSelections: z.coerce.number().int().min(1).max(20),
    active: z.boolean().default(true),
  })
  .refine((value) => value.maximumSelections >= value.minimumSelections, {
    message: "O máximo deve ser maior ou igual ao mínimo.",
  });
export const ecommerceOptionSchema = z.object({
  groupId: z.uuid(),
  name: z.string().trim().min(1).max(100),
  priceDelta: z.coerce.number().min(-999999).max(999999),
  position: z.coerce.number().int().min(0).max(999),
});
export const updateEcommerceOptionSchema = z.object({
  optionId: z.uuid("Opção inválida."),
  name: z.string().trim().min(1, "Informe o nome da opção.").max(80),
  priceDelta: z.coerce.number().min(-999999).max(999999),
  active: z.boolean().default(true),
});
export const ecommerceImageSchema = z.object({
  listingId: z.uuid(),
  storagePath: z.string().trim().min(10).max(1000),
  altText: z.string().trim().max(180).optional(),
  isPrimary: z.boolean(),
});
export const ecommerceToggleSchema = z.object({
  id: z.uuid(),
  entity: z.enum(["GROUP", "OPTION", "IMAGE"]),
  active: z.boolean(),
});
export const storeAppearanceSchema = z.object({
  description: z.string().trim().max(1000).optional(),
  storeDescription: z.string().trim().max(5000).optional(),
  instagramHandle: z.string().trim().max(80).optional(),
  whatsappContact: z.string().trim().max(30).optional(),
  contactEmail: z.union([z.email(), z.literal("")]).optional(),
  contactPhone: z.string().trim().max(30).optional(),
  accentColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/),
});
export const storeAssetSchema = z.object({
  assetType: z.enum(["LOGO", "BANNER"]),
  storagePath: z.string().trim().min(10).max(1000),
});
export const ecommerceSuggestionSchema = z
  .object({ listingId: z.uuid(), suggestedListingId: z.uuid(), active: z.boolean() })
  .refine((value) => value.listingId !== value.suggestedListingId, { message: "Selecione outro produto." });

export { PRODUCT_SLUG_MIN_LENGTH, PRODUCT_SLUG_MAX_LENGTH };

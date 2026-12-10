import { describe, expect, it } from "vitest";
import {
  convertToVariationsSchema,
  createEcommerceProductSchema,
  deleteCategorySchema,
  updateOptionGroupSchema,
} from "./ecommerce";
import { controlledProductDeleteSchema } from "./product";
import { publicOrderSchema, updateCouponSchema, updateDeliveryZoneSchema } from "./delivery";

describe("variations, CRUD, and controlled deletion Zod validations", () => {
  it("validates variable product creation with unique values and SKUs", () => {
    const valid = createEcommerceProductSchema.safeParse({
      name: "Suco Natural 500 ml",
      sku: "SUCO-500",
      costPrice: 4,
      salePrice: 10,
      minimumStock: 2,
      initialStock: 0,
      unit: "UN",
      hasVariations: true,
      variationAttributeName: "Sabor",
      displayName: "Suco 500 ml",
      slug: "suco-500-ml",
      onlinePrice: 10,
      isPublished: true,
      variations: [
        { attributeValue: "Laranja", sku: "SUCO-500-LAR", initialStock: 4, minimumStock: 1, active: true },
        { attributeValue: "Uva", sku: "SUCO-500-UVA", priceOverride: 12, initialStock: 2, minimumStock: 1, active: true },
        { attributeValue: "Manga", sku: "SUCO-500-MAN", initialStock: 0, minimumStock: 1, active: true },
      ],
    });
    expect(valid.success).toBe(true);

    const dupValue = createEcommerceProductSchema.safeParse({
      name: "Suco Natural 500 ml",
      sku: "SUCO-500",
      costPrice: 4,
      salePrice: 10,
      minimumStock: 2,
      unit: "UN",
      hasVariations: true,
      variationAttributeName: "Sabor",
      slug: "suco-500-ml",
      variations: [
        { attributeValue: "Laranja", sku: "SUCO-1", initialStock: 1, minimumStock: 0, active: true },
        { attributeValue: "laranja", sku: "SUCO-2", initialStock: 1, minimumStock: 0, active: true },
      ],
    });
    expect(dupValue.success).toBe(false);
  });

  it("requires reassign target when deleting category with REASSIGN mode", () => {
    const bad = deleteCategorySchema.safeParse({
      categoryId: "11111111-1111-4111-8111-111111111111",
      mode: "REASSIGN",
      reassignCategoryId: "",
    });
    expect(bad.success).toBe(false);

    const unlink = deleteCategorySchema.safeParse({
      categoryId: "11111111-1111-4111-8111-111111111111",
      mode: "UNLINK",
    });
    expect(unlink.success).toBe(true);
  });

  it("validates option group, delivery zone, coupon, and legacy conversion updates", () => {
    expect(
      updateOptionGroupSchema.safeParse({
        groupId: "11111111-1111-4111-8111-111111111111",
        name: "Embalagem",
        minimumSelections: 1,
        maximumSelections: 2,
        active: true,
      }).success,
    ).toBe(true);

    expect(
      updateDeliveryZoneSchema.safeParse({
        zoneId: "11111111-1111-4111-8111-111111111111",
        name: "Centro Expandido",
        neighborhood: "Centro",
        fee: 6.5,
        minimumOrder: 25,
        active: true,
      }).success,
    ).toBe(true);

    expect(
      updateCouponSchema.safeParse({
        couponId: "11111111-1111-4111-8111-111111111111",
        code: "suco10",
        discountType: "PERCENT",
        discountValue: 10,
        minimumOrder: 20,
        usageLimit: 50,
        active: true,
      }).success,
    ).toBe(true);

    expect(
      convertToVariationsSchema.safeParse({
        productId: "11111111-1111-4111-8111-111111111111",
        variationAttributeName: "Sabor",
        variations: [
          { attributeValue: "Laranja", sku: "S-1", allocatedStock: 4, initialStock: 0, minimumStock: 0, active: true },
        ],
      }).success,
    ).toBe(true);
  });

  it("enforces two independent checkboxes when controlled deletion has stock > 0", () => {
    const missingWriteoff = controlledProductDeleteSchema.safeParse({
      productId: "11111111-1111-4111-8111-111111111111",
      confirmDelete: true,
      confirmStockWriteoff: false,
      expectedStockTotal: 6,
      expectedImpactSignature: "1234567890abcdef",
      clientRequestId: "22222222-2222-4222-8222-222222222222",
    });
    expect(missingWriteoff.success).toBe(false);

    const zeroStock = controlledProductDeleteSchema.safeParse({
      productId: "11111111-1111-4111-8111-111111111111",
      confirmDelete: true,
      confirmStockWriteoff: false,
      expectedStockTotal: 0,
      expectedImpactSignature: "1234567890abcdef",
      clientRequestId: "22222222-2222-4222-8222-222222222222",
    });
    expect(zeroStock.success).toBe(true);
  });

  it("accepts variation_id and expected quote snapshots in publicOrderSchema", () => {
    const res = publicOrderSchema.safeParse({
      slug: "loja-sucos",
      customerName: "Maria Silva",
      customerPhone: "11999998888",
      fulfillment: "PICKUP",
      deliveryZoneId: null,
      address: null,
      paymentMethod: "PIX",
      cashChangeFor: null,
      expectedTotal: 25,
      expectedSubtotal: 25,
      expectedDeliveryFee: 0,
      expectedDiscount: 0,
      clientRequestId: "33333333-3333-4333-8333-333333333333",
      items: [
        {
          product_id: "11111111-1111-4111-8111-111111111111",
          variation_id: "44444444-4444-4444-8444-444444444444",
          quantity: 2,
          option_ids: [],
        },
      ],
    });
    expect(res.success).toBe(true);
  });
});

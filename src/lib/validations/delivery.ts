import { z } from "zod";

const paymentMethod = z.enum(["CASH", "PIX", "CREDIT_CARD", "DEBIT_CARD"]);
const deliveryFields = {
  fulfillment: z.enum(["DELIVERY", "PICKUP", "LOCAL"]),
  deliveryZoneId: z.uuid().nullable(),
  address: z
    .object({
      street: z.string().trim().max(150),
      number: z.string().trim().max(30),
      complement: z.string().trim().max(100),
      neighborhood: z.string().trim().max(100),
    })
    .nullable(),
};

const validateDelivery = (value: z.infer<z.ZodObject<typeof deliveryFields>>, context: z.RefinementCtx) => {
  if (value.fulfillment === "DELIVERY" && (!value.deliveryZoneId || !value.address?.street || !value.address.number)) {
    context.addIssue({ code: "custom", message: "Informe a área e o endereço de entrega." });
  }
};

export const publicOrderDeliverySchema = z.object(deliveryFields).superRefine(validateDelivery);

export const publicOrderSchema = z
  .object({
    slug: z
      .string()
      .trim()
      .min(3)
      .max(100)
      .regex(/^[a-z0-9-]+$/),
    customerName: z.string().trim().min(2).max(150),
    customerPhone: z.string().trim().min(8).max(30),
    ...deliveryFields,
    paymentMethod,
    cashChangeFor: z.number().nonnegative().nullable(),
    couponCode: z.string().trim().max(50).optional(),
    notes: z.string().trim().max(500).optional(),
    checkoutToken: z.string().trim().optional(),
    expectedTotal: z.number().optional(),
    expectedSubtotal: z.number().optional(),
    expectedDeliveryFee: z.number().optional(),
    expectedDiscount: z.number().optional(),
    clientRequestId: z.uuid().optional(),
    items: z
      .array(
        z.object({
          product_id: z.uuid(),
          variation_id: z.uuid().nullable().optional(),
          quantity: z.number().positive().max(999),
          option_ids: z.array(z.uuid()).max(50).default([]),
        }),
      )
      .min(1)
      .max(100),
  })
  .superRefine(validateDelivery);

export const quoteOrderSchema = z.object({
  slug: z.string().trim().min(3).max(100),
  fulfillment: z.enum(["DELIVERY", "PICKUP", "LOCAL"]),
  deliveryZoneId: z
    .union([z.uuid(), z.literal(""), z.null()])
    .optional()
    .transform((v) => v || null),
  couponCode: z
    .string()
    .trim()
    .max(50)
    .optional()
    .transform((v) => v || null),
  items: z
    .array(
      z.object({
        product_id: z.uuid(),
        variation_id: z.uuid().nullable().optional(),
        quantity: z.number().positive().max(999),
        option_ids: z.array(z.uuid()).max(50).default([]),
      }),
    )
    .default([]),
});

export const transitionOrderSchema = z.object({
  orderId: z.uuid(),
  status: z.enum(["CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]),
  notes: z.string().trim().max(500).optional(),
  cashSessionId: z
    .union([z.uuid(), z.literal("")])
    .optional()
    .transform((value) => value || null),
});

export const deliverySettingsSchema = z.object({
  storeName: z.string().trim().min(2).max(150),
  minimumOrder: z.coerce.number().min(0).max(999999),
  whatsapp: z.string().trim().max(30).optional(),
  openingHours: z.string().trim().max(200).optional(),
  isOpen: z.boolean(),
  deliveryEnabled: z.boolean(),
  pickupEnabled: z.boolean(),
  localEnabled: z.boolean(),
});
const timeValue = z.union([z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), z.literal("")]);
export const openingHoursSchema = z
  .object({
    days: z
      .array(
        z.object({
          dayOfWeek: z.number().int().min(0).max(6),
          openingTime: timeValue,
          closingTime: timeValue,
          closedAllDay: z.boolean(),
        }),
      )
      .length(7),
  })
  .superRefine((value, context) => {
    value.days.forEach((day, index) => {
      if (!day.closedAllDay && (!day.openingTime || !day.closingTime || day.openingTime >= day.closingTime))
        context.addIssue({
          code: "custom",
          path: ["days", index],
          message: "Informe um intervalo válido para todos os dias abertos.",
        });
    });
  });
export const storeClosureSchema = z.object({
  closureDate: z.iso.date(),
  reason: z.string().trim().max(200).optional(),
});
export const deliveryZoneSchema = z.object({
  name: z.string().trim().min(2).max(100),
  neighborhood: z.string().trim().min(2).max(100),
  fee: z.coerce.number().min(0).max(99999),
  minimumOrder: z.coerce.number().min(0).max(999999),
});
export const updateDeliveryZoneSchema = deliveryZoneSchema.extend({
  zoneId: z.uuid("Área inválida."),
  active: z.boolean().default(true),
});
export const couponSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .transform((value) => value.toUpperCase()),
  discountType: z.enum(["PERCENT", "FIXED"]),
  discountValue: z.coerce.number().positive().max(999999),
  minimumOrder: z.coerce.number().min(0).max(999999),
  usageLimit: z
    .union([z.coerce.number().int().positive(), z.literal("")])
    .optional()
    .transform((value) => (value === "" ? null : (value ?? null))),
});
export const updateCouponSchema = couponSchema.extend({
  couponId: z.uuid("Cupom inválido."),
  maximumDiscount: z
    .union([z.coerce.number().min(0).max(999999), z.literal(""), z.null()])
    .optional()
    .transform((value) => (value === "" || value === undefined ? null : value)),
  startsAt: z
    .union([z.string().trim(), z.null()])
    .optional()
    .transform((value) => (value ? value : null)),
  endsAt: z
    .union([z.string().trim(), z.null()])
    .optional()
    .transform((value) => (value ? value : null)),
  active: z.boolean().default(true),
});

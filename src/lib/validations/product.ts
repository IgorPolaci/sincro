import { z } from "zod";

export const productSchema = z.object({
  sku: z.string().trim().min(1).max(60),
  name: z.string().trim().min(3).max(180),
  barcode: z.string().trim().max(80).optional(),
  description: z.string().trim().max(2000).optional(),
  cost_price: z.number().nonnegative(),
  sale_price: z.number().nonnegative(),
  minimum_stock: z.number().nonnegative(),
  unit: z.string().trim().min(1).max(10),
  location: z.string().trim().max(80).optional(),
  notes: z.string().trim().max(2000).optional(),
  is_accessory: z.boolean().optional().default(false),
});

export const productAccessoryClassificationSchema = z.object({
  productId: z.uuid("Produto inválido."),
  isAccessory: z.boolean(),
});

export type ProductFormValues = z.input<typeof productSchema>;
export type ProductInput = z.output<typeof productSchema>;
export type ProductAccessoryClassificationInput = z.infer<typeof productAccessoryClassificationSchema>;

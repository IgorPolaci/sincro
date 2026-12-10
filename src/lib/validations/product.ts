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

export const controlledProductDeleteSchema = z
  .object({
    productId: z.uuid("Produto inválido."),
    variationId: z.union([z.uuid("Variação inválida."), z.literal(""), z.null()]).optional().transform((v) => v || null),
    confirmDelete: z.boolean(),
    confirmStockWriteoff: z.boolean().default(false),
    expectedStockTotal: z.coerce.number().min(0).max(999999999),
    expectedImpactSignature: z.string().trim().min(8, "Verificação de impacto obrigatória."),
    reason: z.string().trim().max(300).optional(),
    clientRequestId: z.uuid("Identificador da operação inválido."),
  })
  .superRefine((value, context) => {
    if (!value.confirmDelete) {
      context.addIssue({
        code: "custom",
        path: ["confirmDelete"],
        message: "Confirme a exclusão do cadastro antes de prosseguir.",
      });
    }
    if (value.expectedStockTotal > 0 && !value.confirmStockWriteoff) {
      context.addIssue({
        code: "custom",
        path: ["confirmStockWriteoff"],
        message: "Autorize expressamente a baixa do estoque indicado antes de excluir.",
      });
    }
  });

export type ProductFormValues = z.input<typeof productSchema>;
export type ProductInput = z.output<typeof productSchema>;
export type ProductAccessoryClassificationInput = z.infer<typeof productAccessoryClassificationSchema>;
export type ControlledProductDeleteInput = z.infer<typeof controlledProductDeleteSchema>;

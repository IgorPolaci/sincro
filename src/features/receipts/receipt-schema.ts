import { z } from "zod";
import { onlyDigits, validateCnpj, validateCpf } from "@/lib/br-documents";
import { validateImeiLuhn } from "./imei";
import { calculateReceiptTotals, reaisToCents } from "./receipt-math";
import {
  RECEIPT_CONDITIONS,
  RECEIPT_ITEM_KINDS,
  RECEIPT_PAYMENT_METHODS,
} from "./receipt-text";

export const receiptItemSchema = z
  .object({
    kind: z.enum(RECEIPT_ITEM_KINDS),
    description: z.string().trim().min(1, "Informe a descrição do item").max(200),
    brand: z.string().trim().max(80).optional().nullable(),
    model: z.string().trim().max(100).optional().nullable(),
    color: z.string().trim().max(40).optional().nullable(),
    ram: z.string().trim().max(40).optional().nullable(),
    storage: z.string().trim().max(40).optional().nullable(),
    imei1: z.string().trim().max(24).optional().nullable(),
    imei2: z.string().trim().max(24).optional().nullable(),
    serial: z.string().trim().max(80).optional().nullable(),
    condition: z.enum(RECEIPT_CONDITIONS).default("NEW"),
    quantity: z.number().positive("Quantidade deve ser maior que zero").max(10000),
    unit_price: z.number().min(0, "Valor não pode ser negativo").max(10_000_000, "Valor máximo excedido"),
    discount: z.number().min(0).max(10_000_000).default(0),
    product_id: z.uuid().optional().nullable(),
  })
  .superRefine((item, ctx) => {
    for (const [field, raw] of [
      ["imei1", item.imei1],
      ["imei2", item.imei2],
    ] as const) {
      const cleaned = raw?.trim() ?? "";
      if (!cleaned) continue;
      if (!validateImeiLuhn(cleaned)) {
        ctx.addIssue({
          code: "custom",
          path: [field],
          message: "IMEI inválido (deve ter 15 dígitos e passar na validação Luhn).",
        });
      }
    }

    if (item.kind === "PHONE") {
      if (!item.brand?.trim() && !item.model?.trim() && !item.description?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["model"],
          message: "Informe a marca ou modelo do aparelho.",
        });
      }
    }
  });

export const receiptPaymentSchema = z.object({
  method: z.enum(RECEIPT_PAYMENT_METHODS),
  amount: z.number().positive("Valor do pagamento deve ser maior que zero").max(10_000_000),
  installments: z.number().int().min(1).max(24).optional().nullable(),
});

export const createReceiptSchema = z
  .object({
    business_unit_id: z.uuid("Unidade operacional inválida"),
    idempotency_key: z.uuid("Chave de idempotência inválida"),
    customer_id: z.uuid("Cliente inválido").optional().nullable(),
    customer_name: z.string().trim().min(2, "Informe o nome do cliente").max(160),
    customer_document: z.string().trim().max(20).optional().nullable(),
    customer_phone: z.string().trim().max(24).optional().nullable(),
    customer_address: z.string().trim().max(320).optional().nullable(),
    issued_on: z.iso.date("Data de emissão inválida"),
    city: z.string().trim().min(2, "Informe a cidade").max(100),
    discount: z.number().min(0, "Desconto inválido").max(10_000_000),
    amount_in_words: z.string().trim().min(3, "Informe o valor por extenso").max(300),
    warranty_days: z.number().int().min(0).max(3650),
    warranty_text: z.string().trim().max(2000),
    notes: z.string().trim().max(1000).optional().nullable(),
    show_signatures: z.boolean().default(false),
    source_type: z.enum(["SERVICE_ORDER", "SALE"]).optional().nullable(),
    source_id: z.uuid().optional().nullable(),
    items: z
      .array(receiptItemSchema)
      .min(1, "Adicione ao menos 1 item")
      .max(30, "Máximo de 30 itens por recibo"),
    payments: z
      .array(receiptPaymentSchema)
      .min(1, "Informe ao menos uma forma de pagamento")
      .max(10, "Máximo de 10 formas de pagamento"),
  })
  .superRefine((data, ctx) => {
    const docDigits = onlyDigits(data.customer_document);
    if (docDigits) {
      if (docDigits.length === 11 && !validateCpf(docDigits)) {
        ctx.addIssue({
          code: "custom",
          path: ["customer_document"],
          message: "CPF inválido.",
        });
      } else if (docDigits.length === 14 && !validateCnpj(docDigits)) {
        ctx.addIssue({
          code: "custom",
          path: ["customer_document"],
          message: "CNPJ inválido.",
        });
      } else if (docDigits.length !== 11 && docDigits.length !== 14) {
        ctx.addIssue({
          code: "custom",
          path: ["customer_document"],
          message: "Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido.",
        });
      }
    }

    const totals = calculateReceiptTotals({
      items: data.items.map((item) => ({
        quantity: item.quantity,
        unitPriceCents: reaisToCents(item.unit_price),
        discountCents: reaisToCents(item.discount),
      })),
      discountCents: reaisToCents(data.discount),
      payments: data.payments.map((p) => ({
        method: p.method,
        amountCents: reaisToCents(p.amount),
      })),
    });

    if (totals.totalCents <= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["discount"],
        message: "O total do recibo deve ser maior que zero.",
      });
    } else if (totals.totalCents > 10_000_000 * 100) {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: "O total do recibo excede o limite permitido.",
      });
    }

    if (!totals.isBalanced) {
      ctx.addIssue({
        code: "custom",
        path: ["payments"],
        message: "A soma dos pagamentos deve ser igual ao total do recibo.",
      });
    }
  });

export type CreateReceiptInput = z.infer<typeof createReceiptSchema>;

export const cancelReceiptSchema = z.object({
  id: z.uuid("Recibo inválido"),
  reason: z.string().trim().min(5, "Informe o motivo com ao menos 5 caracteres").max(500),
});

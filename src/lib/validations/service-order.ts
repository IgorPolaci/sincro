import { z } from "zod";
import { BOARD_QUICK_FILTER_IDS } from "@/features/service-orders/dashboard-config";

const optionalText=(max:number)=>z.string().trim().max(max).optional().transform(value=>value||undefined);

export const serviceOrderSchema=z.object({
  customerId:z.uuid('Selecione um cliente.'),
  equipmentName:z.string().trim().min(2,'Informe o equipamento.').max(120),
  brandName:optionalText(100),modelName:optionalText(100),serialNumber:optionalText(100),imei:optionalText(30),
  color:optionalText(50),voltage:optionalText(30),invoiceNumber:optionalText(60),accessories:optionalText(500),
  reportedDefect:z.string().trim().min(5,'Descreva o defeito relatado.').max(2000),
  visibleDamage:optionalText(2000),generalNotes:optionalText(3000),accessInstructions:optionalText(500),
  assignedTechnicianId:z.union([z.uuid(),z.literal('')]).optional().transform(value=>value||undefined),
  estimatedDeliveryAt:z.union([z.iso.datetime({local:true}),z.literal('')]).optional().transform(value=>value||undefined),
  isWarranty:z.preprocess(value=>value==='on'||value===true,z.boolean()),
  warrantyReferenceId:z.union([z.uuid(),z.literal('')]).optional().transform(value=>value||undefined),
});

export const SERVICE_ORDER_STATUS_COLORS = [
  "slate",
  "blue",
  "cyan",
  "emerald",
  "amber",
  "orange",
  "red",
  "violet",
] as const;

export type ServiceOrderStatusColor = (typeof SERVICE_ORDER_STATUS_COLORS)[number];

export const serviceOrderStatusSchema=z.object({
  serviceOrderId:z.uuid(),statusCode:z.string().trim().regex(/^[A-Z0-9_]+$/),note:optionalText(500),
});

export const loadMoreServiceOrdersSchema = z.object({
  statusCode: z.string().trim().regex(/^[A-Z0-9_]+$/),
  offset: z.number().int().min(0).max(50000),
  q: z.string().trim().max(120).optional().default(""),
  filtro: z.enum(BOARD_QUICK_FILTER_IDS).optional(),
  tecnico: z.union([z.uuid(), z.literal("none")]).optional(),
});

export const saveServiceOrderStatusSchema = z.object({
  statusId: z.uuid().nullable().optional().default(null),
  name: z
    .string()
    .trim()
    .min(2, "O nome da coluna deve ter pelo menos 2 caracteres.")
    .max(40, "O nome da coluna pode ter no máximo 40 caracteres."),
  color: z.enum(SERVICE_ORDER_STATUS_COLORS),
});

export const toggleServiceOrderStatusActiveSchema = z.object({
  statusId: z.uuid(),
  active: z.boolean(),
});

export const reorderServiceOrderStatusesSchema = z.object({
  statusIds: z.array(z.uuid()).min(1, "Informe ao menos uma coluna ativa."),
});

export const serviceOrderServiceSchema=z.object({
  serviceOrderId:z.uuid(),
  serviceId:z.union([z.uuid(),z.literal(''),z.null()]).optional().transform(value=>value||null),
  description:z.string().trim().min(2,'Informe a descrição do serviço.').max(500),
  quantity:z.coerce.number().positive('Quantidade deve ser maior que zero.').max(10000),
  unitPrice:z.coerce.number().min(0,'Valor unitário não pode ser negativo.').max(10_000_000),
  discount:z.coerce.number().min(0,'Desconto não pode ser negativo.').max(10_000_000).default(0),
  warrantyDays:z.coerce.number().int().min(0).max(3650).default(90),
});

export const serviceOrderPartSchema=z.object({
  serviceOrderId:z.uuid(),
  productId:z.uuid('Selecione uma peça.'),
  quantity:z.coerce.number().positive('Quantidade deve ser maior que zero.').max(10000),
  unitPrice:z.coerce.number().min(0,'Valor unitário não pode ser negativo.').max(10_000_000),
  discount:z.coerce.number().min(0,'Desconto não pode ser negativo.').max(10_000_000).default(0),
});

export const serviceCatalogItemSchema = z.object({
  id: z.union([z.uuid(), z.literal(""), z.null()]).optional().transform((value) => value || null),
  name: z
    .string()
    .trim()
    .min(2, "O nome do serviço deve ter pelo menos 2 caracteres.")
    .max(120, "O nome do serviço deve ter no máximo 120 caracteres."),
  description: z
    .string()
    .trim()
    .max(500, "A descrição deve ter no máximo 500 caracteres.")
    .optional()
    .transform((value) => value || null),
  price: z.coerce
    .number({ error: "Informe um valor válido." })
    .min(0, "O valor não pode ser negativo.")
    .max(10_000_000, "Valor máximo excedido.")
    .transform((value) => Math.round(value * 100) / 100),
  warrantyDays: z.coerce
    .number({ error: "Informe a garantia em dias." })
    .int("A garantia deve ser um número inteiro de dias.")
    .min(0, "A garantia não pode ser negativa.")
    .max(3650, "Garantia máxima de 3650 dias."),
  estimatedMinutes: z
    .union([
      z.literal(""),
      z.null(),
      z.coerce
        .number({ error: "Tempo estimado inválido." })
        .int("Informe o tempo estimado em minutos inteiros.")
        .min(0, "Tempo estimado inválido.")
        .max(1440, "Tempo estimado máximo de 1440 minutos."),
    ])
    .optional()
    .transform((value) => (value === "" || value === null || value === undefined || value === 0 ? null : value)),
  active: z.preprocess((value) => value === "on" || value === true || value === "true", z.boolean()).default(true),
  position: z.coerce
    .number({ error: "Posição inválida." })
    .int("Posição deve ser inteira.")
    .min(0, "Posição não pode ser negativa.")
    .max(100000)
    .default(0),
});

export type ServiceCatalogItemInput = z.input<typeof serviceCatalogItemSchema>;

export const serviceOrderInitialServiceSchema = serviceOrderServiceSchema
  .omit({ serviceOrderId: true })
  .refine((item) => item.discount <= Math.round(item.quantity * item.unitPrice * 100) / 100, {
    message: "Desconto maior que o valor do serviço.",
    path: ["discount"],
  });

export const serviceOrderInitialPartSchema = serviceOrderPartSchema
  .omit({ serviceOrderId: true })
  .refine((item) => item.discount <= Math.round(item.quantity * item.unitPrice * 100) / 100, {
    message: "Desconto maior que o valor da peça.",
    path: ["discount"],
  });

export const serviceOrderInitialServicesArraySchema = z
  .array(serviceOrderInitialServiceSchema)
  .max(30, "Máximo de 30 serviços na abertura da O.S.");

export const serviceOrderInitialPartsArraySchema = z
  .array(serviceOrderInitialPartSchema)
  .max(30, "Máximo de 30 peças na abertura da O.S.");

export type InitialServiceItem = z.infer<typeof serviceOrderInitialServiceSchema>;
export type InitialPartItem = z.infer<typeof serviceOrderInitialPartSchema>;

function isBlankRawServiceRow(row: unknown): boolean {
  if (!row || typeof row !== "object") return false;
  const r = row as Record<string, unknown>;
  const serviceId = String(r.serviceId ?? "").trim();
  const description = String(r.description ?? "").trim();
  const unitPriceRaw = String(r.unitPrice ?? "").trim();
  const discountRaw = String(r.discount ?? "").trim();
  const hasPrice = unitPriceRaw !== "" && Number(unitPriceRaw) !== 0;
  const hasDiscount = discountRaw !== "" && Number(discountRaw) !== 0;
  return !serviceId && !description && !hasPrice && !hasDiscount;
}

function isBlankRawPartRow(row: unknown): boolean {
  if (!row || typeof row !== "object") return false;
  const r = row as Record<string, unknown>;
  const productId = String(r.productId ?? "").trim();
  const unitPriceRaw = String(r.unitPrice ?? "").trim();
  const discountRaw = String(r.discount ?? "").trim();
  const hasPrice = unitPriceRaw !== "" && Number(unitPriceRaw) !== 0;
  const hasDiscount = discountRaw !== "" && Number(discountRaw) !== 0;
  return !productId && !hasPrice && !hasDiscount;
}

export function parseInitialServiceOrderItems(
  rawServicesJson: unknown,
  rawPartsJson: unknown,
): { services: InitialServiceItem[]; parts: InitialPartItem[]; error?: undefined } | { error: string } {
  let rawServices: unknown[] = [];
  let rawParts: unknown[] = [];

  try {
    if (typeof rawServicesJson === "string" && rawServicesJson.trim() !== "") {
      const parsed = JSON.parse(rawServicesJson);
      if (!Array.isArray(parsed)) return { error: "Lista de serviços inválida." };
      rawServices = parsed;
    }
    if (typeof rawPartsJson === "string" && rawPartsJson.trim() !== "") {
      const parsed = JSON.parse(rawPartsJson);
      if (!Array.isArray(parsed)) return { error: "Lista de peças inválida." };
      rawParts = parsed;
    }
  } catch {
    return { error: "Dados inválidos nos itens da O.S." };
  }

  const nonEmptyServices = rawServices.filter((row) => !isBlankRawServiceRow(row));
  const nonEmptyParts = rawParts.filter((row) => !isBlankRawPartRow(row));

  const parsedServices = serviceOrderInitialServicesArraySchema.safeParse(nonEmptyServices);
  if (!parsedServices.success) {
    return { error: parsedServices.error.issues[0]?.message ?? "Serviço inicial inválido." };
  }

  const parsedParts = serviceOrderInitialPartsArraySchema.safeParse(nonEmptyParts);
  if (!parsedParts.success) {
    return { error: parsedParts.error.issues[0]?.message ?? "Peça inicial inválida." };
  }

  return {
    services: parsedServices.data,
    parts: parsedParts.data,
  };
}

export const serviceOrderItemRemovalSchema=z.object({
  serviceOrderId:z.uuid(),itemId:z.uuid(),itemType:z.enum(['SERVICE','PART']),reason:z.string().trim().min(3).max(500),
});

export const checklistItemSchema=z.object({serviceOrderId:z.uuid(),label:z.string().trim().min(2).max(200)});
export const checklistUpdateSchema=z.object({itemId:z.uuid(),serviceOrderId:z.uuid(),checked:z.preprocess(value=>value==='on'||value===true,z.boolean()),notes:optionalText(500)});
export const serviceOrderNoteSchema=z.object({
  serviceOrderId:z.uuid(),
  note:z.string().trim().min(2,'Informe uma anotação com ao menos 2 caracteres.').max(2000,'A anotação deve ter no máximo 2000 caracteres.'),
});
export const serviceOrderPhotoRegistrationSchema=z.object({
  serviceOrderId:z.uuid(),storagePath:z.string().trim().min(10).max(1000),caption:optionalText(300),
});
export const serviceOrderDocumentSchema=z.object({
  serviceOrderId:z.uuid(),type:z.enum(['ENTRY','QUOTE','RECEIPT','WARRANTY','TECHNICAL_REPORT']),
  paperFormat:z.enum(['A4','THERMAL_80','THERMAL_58']),
});
export const serviceOrderBillingSchema=z.object({
  serviceOrderId:z.uuid(),cashSessionId:z.uuid().nullable().optional(),
  payments:z.array(z.object({method:z.enum(['CASH','PIX','CREDIT_CARD','DEBIT_CARD','BANK_TRANSFER','BOLETO','OTHER']),amount:z.number().positive(),reference:optionalText(200)})).max(20),
});
export const serviceOrderRefundSchema=z.object({serviceOrderId:z.uuid(),reason:z.string().trim().min(5).max(500),cashSessionId:z.union([z.uuid(),z.literal('')]).optional().transform(value=>value||null)});

export const scheduleServiceOrderPickupSchema = z.object({
  serviceOrderId: z.uuid(),
  pickupAt: z
    .union([
      z.iso.datetime({ offset: true }),
      z.iso.datetime({ local: true }),
      z.literal(""),
      z.null(),
    ])
    .optional()
    .transform((value) => (value ? value : null)),
  note: optionalText(300),
});

export const updateServiceOrderDetailsSchema = z.object({
  serviceOrderId: z.uuid(),
  equipmentName: z.string().trim().min(2, "Informe o equipamento.").max(120),
  brandName: optionalText(100),
  modelName: optionalText(100),
  serialNumber: optionalText(100),
  imei: optionalText(30),
  color: optionalText(50),
  voltage: optionalText(30),
  invoiceNumber: optionalText(60),
  accessories: optionalText(500),
  reportedDefect: z.string().trim().min(5, "Descreva o defeito relatado.").max(2000),
  visibleDamage: optionalText(2000),
  generalNotes: optionalText(3000),
  assignedTechnicianId: z
    .union([z.uuid(), z.literal(""), z.null()])
    .optional()
    .transform((value) => (value ? value : null)),
  estimatedDeliveryAt: z
    .union([
      z.iso.datetime({ offset: true }),
      z.iso.datetime({ local: true }),
      z.literal(""),
      z.null(),
    ])
    .optional()
    .transform((value) => (value ? value : null)),
  isWarranty: z.boolean(),
});

export type ServiceOrderInput=z.input<typeof serviceOrderSchema>;

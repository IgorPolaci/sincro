import { z } from "zod";

export const IMPORT_MAX_FILE_BYTES = 50 * 1024 * 1024;
export const IMPORT_BATCH_SIZE = 200;
export const IMPORT_RPC_MAX_ROWS = 500;

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const optionalNullableTrimmed = (max: number, label: string) =>
  z
    .union([z.string(), z.null(), z.undefined()])
    .transform((value) => (typeof value === "string" ? value.trim() : ""))
    .refine((value) => value.length <= max, `${label} deve ter no máximo ${max} caracteres`)
    .transform((value) => (value === "" ? null : value));

const nullableEmail = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value) => (typeof value === "string" ? value.trim() : ""))
  .refine((value) => value.length <= 180, "E-mail deve ter no máximo 180 caracteres")
  .refine(
    (value) => value === "" || z.email().safeParse(value).success,
    "E-mail inválido",
  )
  .transform((value) => (value === "" ? null : value));

const nullableBirthDate = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value) => (typeof value === "string" ? value.trim() : ""))
  .refine(
    (value) => value === "" || isValidIsoDate(value),
    "Data de nascimento inválida (use AAAA-MM-DD)",
  )
  .transform((value) => (value === "" ? null : value));

const nullableStateUf = z
  .union([z.string(), z.null(), z.undefined()])
  .transform((value) => (typeof value === "string" ? value.trim().toUpperCase() : ""))
  .refine((value) => value === "" || /^[A-Z]{2}$/.test(value), "UF deve ter 2 letras")
  .transform((value) => (value === "" ? null : value));

export const customerImportRowSchema = z.object({
  row_number: z.number().int().positive(),
  external_ref: optionalNullableTrimmed(120, "Referência externa"),
  type: z
    .string()
    .transform((value) => value.trim().toUpperCase())
    .pipe(z.enum(["PERSON", "COMPANY"], { error: "Tipo deve ser PERSON ou COMPANY" })),
  name: z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length >= 3, "Nome deve ter ao menos 3 caracteres")
    .refine((value) => value.length <= 160, "Nome deve ter no máximo 160 caracteres"),
  legal_name: optionalNullableTrimmed(180, "Razão social"),
  document: optionalNullableTrimmed(18, "Documento"),
  state_registration: optionalNullableTrimmed(30, "Inscrição estadual"),
  phone: optionalNullableTrimmed(20, "Telefone"),
  whatsapp: optionalNullableTrimmed(20, "WhatsApp"),
  email: nullableEmail,
  birth_date: nullableBirthDate,
  zip_code: optionalNullableTrimmed(12, "CEP"),
  street: optionalNullableTrimmed(200, "Endereço"),
  number: optionalNullableTrimmed(30, "Número"),
  complement: optionalNullableTrimmed(100, "Complemento").optional().transform((v) => v ?? null),
  neighborhood: optionalNullableTrimmed(100, "Bairro"),
  city: optionalNullableTrimmed(100, "Cidade"),
  state: nullableStateUf,
  notes: optionalNullableTrimmed(2000, "Observações")
    .optional()
    .transform((v) => v ?? null),
});

export type CustomerImportRow = z.infer<typeof customerImportRowSchema>;

export const customerImportBatchSchema = z.object({
  rows: z
    .array(customerImportRowSchema)
    .min(1, "O lote precisa de ao menos 1 linha.")
    .max(IMPORT_RPC_MAX_ROWS, `O lote deve ter no máximo ${IMPORT_RPC_MAX_ROWS} linhas.`),
});

export const customerImportFinalizeSchema = z.object({
  totalRows: z.number().int().nonnegative(),
  validRows: z.number().int().nonnegative(),
  invalidRows: z.number().int().nonnegative(),
  inserted: z.number().int().nonnegative(),
  alreadyImported: z.number().int().nonnegative(),
  skippedDocument: z.number().int().nonnegative(),
  status: z.enum(["COMPLETED", "FAILED"]).default("COMPLETED"),
  errors: z
    .array(
      z.object({
        row_number: z.number().int().positive().nullable().optional(),
        code: z.string().trim().min(1).max(40),
        message: z.string().trim().min(1).max(160),
      }),
    )
    .max(500)
    .default([]),
});

export type CustomerImportFinalizeInput = z.infer<typeof customerImportFinalizeSchema>;

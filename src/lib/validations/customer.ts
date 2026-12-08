import { z } from "zod";
import {
  UF_LIST,
  formatDocument,
  onlyDigits,
  validateCnpj,
  validateCpf,
} from "@/lib/br-documents";

const optionalEmail = z.union([z.literal(""), z.email("E-mail inválido")]);

export const customerAddressSchema = z.object({
  zip_code: z.string().trim().max(12, "CEP inválido").optional(),
  street: z.string().trim().max(160, "Logradouro deve ter no máximo 160 caracteres").optional(),
  number: z.string().trim().max(20, "Número deve ter no máximo 20 caracteres").optional(),
  complement: z.string().trim().max(80, "Complemento deve ter no máximo 80 caracteres").optional(),
  neighborhood: z.string().trim().max(80, "Bairro deve ter no máximo 80 caracteres").optional(),
  city: z.string().trim().max(80, "Cidade deve ter no máximo 80 caracteres").optional(),
  state: z.union([z.literal(""), z.enum(UF_LIST, { error: "UF inválida" })]).optional(),
});

export type CustomerAddressInput = z.infer<typeof customerAddressSchema>;

export function hasAnyAddressField(address?: CustomerAddressInput | null): boolean {
  if (!address) return false;
  return Boolean(
    onlyDigits(address.zip_code) ||
      address.street?.trim() ||
      address.number?.trim() ||
      address.complement?.trim() ||
      address.neighborhood?.trim() ||
      address.city?.trim() ||
      address.state?.trim(),
  );
}

export const customerSchema = z
  .object({
    type: z.enum(["PERSON", "COMPANY"]),
    name: z.string().trim().min(3, "Informe ao menos 3 caracteres").max(160),
    legal_name: z.string().trim().max(180).optional(),
    document: z.string().trim().max(18).optional(),
    phone: z.string().trim().max(20).optional(),
    whatsapp: z.string().trim().max(20).optional(),
    email: optionalEmail.optional(),
    notes: z.string().trim().max(2000).optional(),
    address: customerAddressSchema.optional(),
  })
  .superRefine((data, ctx) => {
    const docTrimmed = data.document?.trim() ?? "";
    if (docTrimmed) {
      if (data.type === "PERSON" && !validateCpf(docTrimmed)) {
        ctx.addIssue({
          code: "custom",
          path: ["document"],
          message: "CPF inválido. Verifique os dígitos informados.",
        });
      } else if (data.type === "COMPANY" && !validateCnpj(docTrimmed)) {
        ctx.addIssue({
          code: "custom",
          path: ["document"],
          message: "CNPJ inválido. Verifique os dígitos informados.",
        });
      }
    }

    if (data.address && hasAnyAddressField(data.address)) {
      const zipDigits = onlyDigits(data.address.zip_code);
      if (data.address.zip_code?.trim() && zipDigits.length !== 8) {
        ctx.addIssue({
          code: "custom",
          path: ["address", "zip_code"],
          message: "CEP deve conter 8 dígitos.",
        });
      }
      if (!data.address.street?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["address", "street"],
          message: "Informe o logradouro.",
        });
      }
      if (!data.address.city?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["address", "city"],
          message: "Informe a cidade.",
        });
      }
      if (!data.address.state?.trim()) {
        ctx.addIssue({
          code: "custom",
          path: ["address", "state"],
          message: "Selecione a UF.",
        });
      }
    }
  });

export type CustomerInput = z.infer<typeof customerSchema>;

function cleanText(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function normalizeCustomerPayload(input: CustomerInput) {
  const docRaw = input.document?.trim();
  const normalizedDocument = docRaw ? formatDocument(docRaw, input.type) : null;
  const emailRaw = input.email?.trim().toLowerCase();

  const hasAddress = hasAnyAddressField(input.address);
  const zipDigits = onlyDigits(input.address?.zip_code);

  return {
    customer: {
      type: input.type,
      name: input.name.trim(),
      legal_name: cleanText(input.legal_name),
      document: normalizedDocument,
      phone: cleanText(input.phone),
      whatsapp: cleanText(input.whatsapp),
      email: emailRaw || null,
      notes: cleanText(input.notes),
    },
    address: hasAddress
      ? {
          zip_code: zipDigits || null,
          street: cleanText(input.address?.street),
          number: cleanText(input.address?.number),
          complement: cleanText(input.address?.complement),
          neighborhood: cleanText(input.address?.neighborhood),
          city: cleanText(input.address?.city),
          state: cleanText(input.address?.state)?.toUpperCase() ?? null,
        }
      : {
          zip_code: null,
          street: null,
          number: null,
          complement: null,
          neighborhood: null,
          city: null,
          state: null,
        },
  };
}

import { formatCep, formatDocument, onlyDigits } from "@/lib/br-documents";
import { MH_BRAND } from "@/lib/brand";
import { formatReceiptDatePtBr } from "./format-receipt-date";
import { formatCentsBrl, reaisToCents } from "./receipt-math";

export const RECEIPT_ITEM_KINDS = [
  "PHONE",
  "ACCESSORY",
  "PART",
  "COMPUTER",
  "SERVICE",
  "OTHER",
] as const;

export type ReceiptItemKind = (typeof RECEIPT_ITEM_KINDS)[number];

export const RECEIPT_KIND_LABELS: Record<ReceiptItemKind, string> = {
  PHONE: "Celular",
  ACCESSORY: "Acessório",
  PART: "Peça",
  COMPUTER: "Informática",
  SERVICE: "Serviço",
  OTHER: "Outro",
};

export const RECEIPT_CONDITIONS = ["NEW", "USED", "REFURBISHED"] as const;
export type ReceiptCondition = (typeof RECEIPT_CONDITIONS)[number];

export const RECEIPT_CONDITION_LABELS: Record<ReceiptCondition, string> = {
  NEW: "Novo",
  USED: "Seminovo",
  REFURBISHED: "Recondicionado",
};

export const RECEIPT_PAYMENT_METHODS = [
  "CASH",
  "PIX",
  "DEBIT_CARD",
  "CREDIT_CARD",
  "BANK_TRANSFER",
] as const;

export type ReceiptPaymentMethod = (typeof RECEIPT_PAYMENT_METHODS)[number];

export const RECEIPT_PAYMENT_LABELS: Record<ReceiptPaymentMethod, string> = {
  CASH: "Dinheiro",
  PIX: "PIX",
  DEBIT_CARD: "Débito",
  CREDIT_CARD: "Crédito",
  BANK_TRANSFER: "Transferência",
};

export const DEFAULT_MH_ISSUER = {
  name: "MH INFORMÁTICA E CELULARES",
  document: "34.900.334/0001-33",
  address: "AV. KAKOGAWA 1334, MARINGÁ-PR – CEP: 87025-000",
  phone: "(44) 99919-5079",
  email: null as string | null,
  logo_url: null as string | null,
};

export function buildDefaultWarrantyText(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return "";
  const safeDays = Math.min(3650, Math.round(days));
  const unit = safeDays === 1 ? "DIA" : "DIAS";
  return [
    `ESTA GARANTIA INICIA-SE NA DATA DA ENTREGA DO APARELHO AO USUÁRIO, OUTORGADA PELO PRAZO DE ${safeDays} ${unit}, EM CONFORMIDADE COM O ARTIGO 26 DO CDC;`,
    "ESTA GARANTIA COBRE APENAS O APARELHO;",
    "ESTA GARANTIA NÃO COBRE: SERVIÇOS DE TERCEIROS NÃO AUTORIZADOS, DANOS OCASIONADOS POR MAU USO COMO QUEDAS, QUEBRADOS, CONTATO COM ÁGUA, SUOR OU UMIDADE. ACESSÓRIOS COMO: CABO E FONTE.",
  ].join("\n\n");
}

export function formatMemoryLabel(ram?: string | null, storage?: string | null): string {
  const cleanStorage = storage?.trim();
  const cleanRam = ram?.trim();
  if (cleanStorage && cleanRam) {
    return `${cleanStorage}/${cleanRam.replace(/GB$/i, "")}`;
  }
  return cleanStorage || cleanRam || "";
}

export type ReceiptBodyItem = {
  kind: ReceiptItemKind;
  description: string;
  brand?: string | null;
  model?: string | null;
  color?: string | null;
  ram?: string | null;
  storage?: string | null;
  imei1?: string | null;
  imei2?: string | null;
  serial?: string | null;
  condition?: ReceiptCondition;
  quantity: number;
  unit_price: number;
  discount?: number;
  total?: number;
};

export function buildReceiptItemDescription(item: ReceiptBodyItem): string {
  if (item.kind === "PHONE") {
    const parts = [
      item.brand?.trim(),
      item.model?.trim(),
      formatMemoryLabel(item.ram, item.storage),
      item.color?.trim(),
    ].filter(Boolean);
    return parts.join(" ") || item.description?.trim() || "Aparelho celular";
  }
  return item.description?.trim() || RECEIPT_KIND_LABELS[item.kind];
}

export function buildReceiptItemSummary(items: ReadonlyArray<ReceiptBodyItem>): string {
  if (!items.length) return "Sem itens";
  const first = items[0];
  let head = buildReceiptItemDescription(first);
  if (first.kind === "PHONE") {
    const baseParts = [
      first.brand?.trim(),
      first.model?.trim(),
      first.storage?.trim() || first.ram?.trim(),
    ].filter(Boolean);
    if (baseParts.length > 0) head = baseParts.join(" ");
  }
  if (items.length === 1) return head;
  return `${head} + ${items.length - 1} ${items.length - 1 === 1 ? "item" : "itens"}`;
}

export type ReceiptBodyModel = {
  customerNameUpper: string;
  documentLabel: "CPF" | "CNPJ" | null;
  documentFormatted: string | null;
  totalFormatted: string;
  amountInWords: string;
  cityAndDateLine: string;
  mode: "SINGLE_PHONE" | "SINGLE_GENERIC" | "MULTI_ITEM";
  singlePhone?: {
    brand: string;
    model: string;
    memory: string;
    color: string;
    imei1: string;
    imei2: string;
  };
  singleGeneric?: {
    description: string;
    quantity: number;
    serial: string;
  };
  multiItems?: Array<{
    index: number;
    kindLabel: string;
    description: string;
    quantity: number;
    totalFormatted: string;
    meta: string;
  }>;
};

export function extractCityForDateLine(cityRaw: string | null | undefined): string {
  const cleaned = (cityRaw ?? "Maringá/PR").trim();
  const cityOnly = cleaned.split("/")[0]?.trim() || "Maringá";
  return cityOnly.toUpperCase();
}

export function buildReceiptBody(input: {
  customer_name: string;
  customer_document?: string | null;
  total: number;
  amount_in_words: string;
  issued_on: string;
  city?: string | null;
  items: ReadonlyArray<ReceiptBodyItem>;
}): ReceiptBodyModel {
  const docDigits = onlyDigits(input.customer_document);
  const documentLabel: "CPF" | "CNPJ" | null =
    docDigits.length === 11 ? "CPF" : docDigits.length === 14 ? "CNPJ" : null;
  const documentFormatted = docDigits ? formatDocument(docDigits) : null;
  const totalFormatted = formatCentsBrl(reaisToCents(input.total)).replace(/\u00a0/g, " ");
  const cityUpper = extractCityForDateLine(input.city);
  const dateUpper = formatReceiptDatePtBr(input.issued_on);

  const base = {
    customerNameUpper: (input.customer_name || "CONSUMIDOR").trim().toUpperCase(),
    documentLabel,
    documentFormatted,
    totalFormatted,
    amountInWords: (input.amount_in_words || "").trim().toLowerCase(),
    cityAndDateLine: `${cityUpper}, ${dateUpper}`,
  };

  if (input.items.length === 1 && input.items[0].kind === "PHONE" && Number(input.items[0].quantity) === 1) {
    const phone = input.items[0];
    return {
      ...base,
      mode: "SINGLE_PHONE",
      singlePhone: {
        brand: (phone.brand?.trim() || "—").toUpperCase(),
        model: (phone.model?.trim() || phone.description?.trim() || "—").toUpperCase(),
        memory: (formatMemoryLabel(phone.ram, phone.storage) || "—").toUpperCase(),
        color: (phone.color?.trim() || "—").toUpperCase(),
        imei1: phone.imei1?.trim() || "",
        imei2: phone.imei2?.trim() || "",
      },
    };
  }

  if (input.items.length === 1) {
    const item = input.items[0];
    return {
      ...base,
      mode: "SINGLE_GENERIC",
      singleGeneric: {
        description: buildReceiptItemDescription(item).toUpperCase(),
        quantity: Number(item.quantity),
        serial: item.serial?.trim().toUpperCase() || "",
      },
    };
  }

  return {
    ...base,
    mode: "MULTI_ITEM",
    multiItems: input.items.map((item, idx) => {
      const lineCents =
        item.total !== undefined
          ? reaisToCents(item.total)
          : Math.max(0, Math.round(item.quantity * reaisToCents(item.unit_price)) - reaisToCents(item.discount ?? 0));
      const metaParts = [
        item.imei1 ? `IMEI 1: ${item.imei1}` : null,
        item.imei2 ? `IMEI 2: ${item.imei2}` : null,
        item.serial ? `SÉRIE: ${item.serial}` : null,
      ].filter(Boolean);

      return {
        index: idx + 1,
        kindLabel: RECEIPT_KIND_LABELS[item.kind].toUpperCase(),
        description: buildReceiptItemDescription(item).toUpperCase(),
        quantity: Number(item.quantity),
        totalFormatted: formatCentsBrl(lineCents).replace(/\u00a0/g, " "),
        meta: metaParts.join(" · "),
      };
    }),
  };
}

export function buildReceiptWhatsAppText(input: {
  number: string;
  customer_name: string;
  total: number;
  warranty_days: number;
  items: ReadonlyArray<ReceiptBodyItem>;
}): string {
  const firstName = input.customer_name.trim().split(/\s+/)[0];
  const greeting = firstName ? `Olá, ${firstName}!` : "Olá!";
  const totalFormatted = formatCentsBrl(reaisToCents(input.total)).replace(/\u00a0/g, " ");
  const summary = buildReceiptItemSummary(input.items);
  const warrantyLine =
    input.warranty_days > 0
      ? `Garantia: ${input.warranty_days} ${input.warranty_days === 1 ? "dia" : "dias"}.`
      : "Sem garantia adicional.";

  return [
    `${greeting} Segue o resumo do seu recibo ${input.number}:`,
    `Item: ${summary}`,
    `Valor: ${totalFormatted}`,
    warrantyLine,
    `— ${MH_BRAND.name}`,
  ].join("\n");
}

export function formatCustomerAddressSummary(addr?: {
  street?: string | null;
  number?: string | null;
  complement?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  state?: string | null;
  zip_code?: string | null;
} | null): string | null {
  if (!addr) return null;
  const streetPart = [addr.street?.trim(), addr.number?.trim()].filter(Boolean).join(", ");
  const firstHalf = [streetPart, addr.complement?.trim(), addr.neighborhood?.trim()].filter(Boolean).join(" · ");
  const cityUf = [addr.city?.trim(), addr.state?.trim()].filter(Boolean).join("/");
  const cep = addr.zip_code?.trim() ? `CEP ${formatCep(addr.zip_code)}` : null;
  const result = [firstHalf, cityUf, cep].filter(Boolean).join(" — ");
  return result || null;
}

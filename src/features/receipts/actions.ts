"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getBusinessUnitContext } from "@/lib/business-units";
import { can } from "@/lib/permissions";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { buildCustomerSearchOrFilter } from "@/features/service-orders/customer-search";
import { normalizeImei, validateImeiLuhn } from "./imei";
import { mapCustomerRowToOption } from "./queries";
import { cancelReceiptSchema, createReceiptSchema } from "./receipt-schema";
import type {
  ImeiDuplicateMatch,
  ReceiptCustomerOption,
  ReceiptDraftPrefill,
  ReceiptProductOption,
} from "./types";
import { buildDefaultWarrantyText } from "./receipt-text";

export async function createReceiptAction(
  input: unknown,
): Promise<{ id?: string; error?: string }> {
  const parsed = createReceiptSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos no recibo." };
  }

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Recibos estão disponíveis apenas na unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "receipt.create"))) {
    return { error: "Você não possui permissão para emitir recibos." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return { error: "Sessão expirada. Faça login novamente." };
  }

  const limit = await rateLimit("receipt-create", user.id, 60, 3600);
  if (!limit.allowed) {
    return { error: "Limite de emissão de recibos por hora atingido. Aguarde alguns minutos." };
  }

  const payload = {
    ...parsed.data,
    business_unit_id: current.id,
    items: parsed.data.items.map((item) => ({
      ...item,
      imei1: item.imei1 ? normalizeImei(item.imei1) : null,
      imei2: item.imei2 ? normalizeImei(item.imei2) : null,
    })),
  };

  const { data, error } = await supabase.rpc("create_receipt", { p_payload: payload });
  if (error || !data) {
    if (error?.message?.includes("Acesso negado")) {
      return { error: "Você não possui permissão para emitir recibos." };
    }
    return { error: error?.message || "Não foi possível emitir o recibo." };
  }

  revalidatePath("/recibos");
  revalidatePath("/dashboard");
  return { id: String(data) };
}

export async function cancelReceiptAction(
  input: unknown,
): Promise<{ success?: boolean; error?: string }> {
  const parsed = cancelReceiptSchema.safeParse(input);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Dados inválidos para cancelamento." };
  }

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "receipt.cancel"))) {
    return { error: "Você não possui permissão para cancelar recibos." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_receipt", {
    p_id: parsed.data.id,
    p_reason: parsed.data.reason,
  });

  if (error) {
    if (error.message?.includes("Acesso negado")) {
      return { error: "Você não possui permissão para cancelar recibos." };
    }
    return { error: error.message || "Não foi possível cancelar o recibo." };
  }

  revalidatePath("/recibos");
  revalidatePath(`/recibos/${parsed.data.id}`);
  return { success: true };
}

export async function checkImeiDuplicateAction(rawImei: string): Promise<ImeiDuplicateMatch[]> {
  const digits = normalizeImei(rawImei);
  if (!validateImeiLuhn(digits)) {
    return [];
  }

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return [];
  }

  const allowed =
    (await can({ businessUnitId: current.id }, "receipt.create")) ||
    (await can({ businessUnitId: current.id }, "receipt.view"));
  if (!allowed) return [];

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("find_receipts_by_imei", { p_imei: digits });
  if (error || !Array.isArray(data)) return [];
  return data as ImeiDuplicateMatch[];
}

const searchQuerySchema = z.string().max(120);

export async function searchReceiptCustomersAction(
  rawQuery: string,
): Promise<ReceiptCustomerOption[]> {
  const parsed = searchQuerySchema.safeParse(rawQuery);
  if (!parsed.success) return [];

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") return [];

  const allowed =
    (await can({ businessUnitId: current.id }, "receipt.create")) ||
    (await can({ businessUnitId: current.id }, "customer.view"));
  if (!allowed) return [];

  const supabase = await createClient();
  let query = supabase
    .from("customers")
    .select(
      "id,name,document,phone,whatsapp,customer_addresses(zip_code,street,number,complement,neighborhood,city,state,is_primary)",
    )
    .eq("business_unit_id", current.id)
    .eq("active", true)
    .is("deleted_at", null);

  const orFilter = buildCustomerSearchOrFilter(parsed.data);
  if (orFilter) {
    query = query.or(orFilter);
  }

  const { data } = await query.order("name").limit(30);
  return ((data ?? []) as unknown as Parameters<typeof mapCustomerRowToOption>[0][]).map(
    mapCustomerRowToOption,
  );
}

export async function loadCustomerForEditAction(customerId: string): Promise<{
  customer?: {
    id: string;
    type: "PERSON" | "COMPANY";
    name: string;
    legal_name: string;
    document: string;
    phone: string;
    whatsapp: string;
    email: string;
    notes: string;
    address: {
      zip_code: string;
      street: string;
      number: string;
      complement: string;
      neighborhood: string;
      city: string;
      state: string;
    };
  };
  error?: string;
}> {
  const { current } = await getBusinessUnitContext();
  if (!current) return { error: "Selecione uma unidade operacional." };
  if (!(await can({ businessUnitId: current.id }, "customer.update"))) {
    return { error: "Você não possui permissão para editar clientes." };
  }

  const supabase = await createClient();
  const { data: row } = await supabase
    .from("customers")
    .select("id,type,name,legal_name,document,phone,whatsapp,email,notes")
    .eq("id", customerId)
    .eq("business_unit_id", current.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!row) return { error: "Cliente não encontrado." };

  const { data: addrRows } = await supabase
    .from("customer_addresses")
    .select("zip_code,street,number,complement,neighborhood,city,state")
    .eq("customer_id", customerId)
    .order("is_primary", { ascending: false })
    .order("created_at")
    .limit(1);

  const addr = addrRows?.[0];
  return {
    customer: {
      id: row.id,
      type: row.type as "PERSON" | "COMPANY",
      name: row.name,
      legal_name: row.legal_name ?? "",
      document: row.document ?? "",
      phone: row.phone ?? "",
      whatsapp: row.whatsapp ?? "",
      email: row.email ?? "",
      notes: row.notes ?? "",
      address: {
        zip_code: addr?.zip_code ?? "",
        street: addr?.street ?? "",
        number: addr?.number ?? "",
        complement: addr?.complement ?? "",
        neighborhood: addr?.neighborhood ?? "",
        city: addr?.city ?? "",
        state: (addr?.state ?? "").toUpperCase(),
      },
    },
  };
}

export async function searchReceiptProductsAction(
  rawQuery: string,
): Promise<ReceiptProductOption[]> {
  const parsed = searchQuerySchema.safeParse(rawQuery);
  if (!parsed.success) return [];

  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") return [];

  if (!(await can({ businessUnitId: current.id }, "receipt.create"))) return [];

  const term = parsed.data.replace(/[,%()*\\]/g, " ").replace(/\s+/g, " ").trim();
  const supabase = await createClient();
  let query = supabase
    .from("products")
    .select("id,name,sku,sale_price")
    .eq("business_unit_id", current.id)
    .eq("active", true)
    .is("deleted_at", null);

  if (term) {
    query = query.or(`name.ilike.%${term}%,sku.ilike.%${term}%`);
  }

  const { data } = await query.order("name").limit(25);
  return (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    sale_price: Number(p.sale_price ?? 0),
  }));
}

export async function getLastReceiptForDuplicateAction(): Promise<{
  prefill?: ReceiptDraftPrefill;
  error?: string;
}> {
  const { current } = await getBusinessUnitContext();
  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return { error: "Selecione a unidade Assistência Técnica." };
  }

  if (!(await can({ businessUnitId: current.id }, "receipt.view"))) {
    return { error: "Você não possui permissão para consultar recibos." };
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("receipts")
    .select("*,receipt_items(*)")
    .eq("business_unit_id", current.id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data) {
    return { error: "Nenhum recibo anterior encontrado nesta unidade." };
  }

  const itemsRaw = ((data as { receipt_items?: Array<Record<string, unknown>> }).receipt_items ?? []).sort(
    (a, b) => Number(a.position ?? 0) - Number(b.position ?? 0),
  );

  let customer: ReceiptCustomerOption | null = null;
  if (data.customer_id) {
    const { data: custRow } = await supabase
      .from("customers")
      .select(
        "id,name,document,phone,whatsapp,customer_addresses(zip_code,street,number,complement,neighborhood,city,state,is_primary)",
      )
      .eq("id", data.customer_id)
      .eq("business_unit_id", current.id)
      .is("deleted_at", null)
      .maybeSingle();
    if (custRow) {
      customer = mapCustomerRowToOption(custRow as unknown as Parameters<typeof mapCustomerRowToOption>[0]);
    }
  }

  const warrantyDays = Number(data.warranty_days ?? 90);
  const paymentsRaw = Array.isArray(data.payments)
    ? (data.payments as Array<{ method: string; amount: number; installments?: number | null }>)
    : [];

  return {
    prefill: {
      source_type: null,
      source_id: null,
      customer,
      customer_name: String(data.customer_name ?? ""),
      customer_document: String(data.customer_document ?? ""),
      customer_phone: String(data.customer_phone ?? ""),
      customer_address: String(data.customer_address ?? ""),
      discount: Number(data.discount ?? 0),
      warranty_days: warrantyDays,
      warranty_text: String(data.warranty_text ?? "") || buildDefaultWarrantyText(warrantyDays),
      notes: String(data.notes ?? ""),
      city: String(data.city ?? "Maringá/PR"),
      show_signatures: Boolean(data.show_signatures),
      items: itemsRaw.map((item) => ({
        kind: item.kind as ReceiptDraftPrefill["items"][number]["kind"],
        description: String(item.description ?? ""),
        brand: String(item.brand ?? ""),
        model: String(item.model ?? ""),
        color: String(item.color ?? ""),
        ram: String(item.ram ?? ""),
        storage: String(item.storage ?? ""),
        imei1: "",
        imei2: "",
        serial: "",
        condition: (item.condition as ReceiptDraftPrefill["items"][number]["condition"]) ?? "NEW",
        quantity: Number(item.quantity ?? 1),
        unit_price: Number(item.unit_price ?? 0).toFixed(2).replace(".", ","),
        discount:
          Number(item.discount ?? 0) > 0
            ? Number(item.discount).toFixed(2).replace(".", ",")
            : "",
        product_id: (item.product_id as string | null) ?? null,
      })),
      payments: paymentsRaw.map((p) => ({
        method: p.method as ReceiptDraftPrefill["payments"][number]["method"],
        amount: Number(p.amount ?? 0),
        installments: p.installments ?? null,
      })),
    },
  };
}

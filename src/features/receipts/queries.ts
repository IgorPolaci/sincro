import "server-only";

import { normalizeBrandName } from "@/lib/brand";
import { onlyDigits } from "@/lib/br-documents";
import { createClient } from "@/lib/supabase/server";
import { validateImeiLuhn } from "./imei";
import {
  DEFAULT_MH_ISSUER,
  buildDefaultWarrantyText,
  formatCustomerAddressSummary,
} from "./receipt-text";
import type {
  ReceiptCustomerOption,
  ReceiptDraftPrefill,
  ReceiptIssuerSnapshot,
  ReceiptItemRecord,
  ReceiptPaymentItem,
  ReceiptProductOption,
  ReceiptRecord,
} from "./types";

type RawCustomerRow = {
  id: string;
  name: string;
  document: string | null;
  phone: string | null;
  whatsapp: string | null;
  customer_addresses?: Array<{
    zip_code: string | null;
    street: string | null;
    number: string | null;
    complement: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
    is_primary: boolean;
  }> | null;
};

export function mapCustomerRowToOption(row: RawCustomerRow): ReceiptCustomerOption {
  const addresses = row.customer_addresses ?? [];
  const primary = addresses.find((a) => a.is_primary) ?? addresses[0] ?? null;
  const addressSummary = formatCustomerAddressSummary(primary);
  return {
    id: row.id,
    name: row.name,
    document: row.document,
    phone: row.phone,
    whatsapp: row.whatsapp,
    city: primary?.city ?? null,
    state: primary?.state ?? null,
    addressSummary,
    hasAddress: Boolean(primary?.street && primary?.city && primary?.state),
  };
}

export async function fetchIssuerSnapshot(
  organizationId: string,
  businessUnitId: string,
): Promise<ReceiptIssuerSnapshot> {
  const supabase = await createClient();
  const [{ data: orgRow }, { data: unitRow }] = await Promise.all([
    supabase
      .from("organizations")
      .select("name,document,email,phone,logo_url")
      .eq("id", organizationId)
      .maybeSingle(),
    supabase
      .from("business_units")
      .select("settings")
      .eq("id", businessUnitId)
      .maybeSingle(),
  ]);

  const rawSettings =
    unitRow?.settings && typeof unitRow.settings === "object" && !Array.isArray(unitRow.settings)
      ? (unitRow.settings as Record<string, unknown>)
      : {};

  const addressSetting =
    typeof rawSettings.address === "string" && rawSettings.address.trim()
      ? rawSettings.address.trim()
      : DEFAULT_MH_ISSUER.address;

  return {
    name: (orgRow?.name ? normalizeBrandName(orgRow.name) : DEFAULT_MH_ISSUER.name).toUpperCase(),
    document: orgRow?.document?.trim() || DEFAULT_MH_ISSUER.document,
    address: addressSetting,
    phone: orgRow?.phone?.trim() || DEFAULT_MH_ISSUER.phone,
    email: orgRow?.email?.trim() || null,
    logo_url: orgRow?.logo_url?.trim() || null,
  };
}

export async function fetchInitialReceiptCustomers(
  businessUnitId: string,
): Promise<ReceiptCustomerOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("customers")
    .select(
      "id,name,document,phone,whatsapp,customer_addresses(zip_code,street,number,complement,neighborhood,city,state,is_primary)",
    )
    .eq("business_unit_id", businessUnitId)
    .eq("active", true)
    .is("deleted_at", null)
    .order("name")
    .limit(30);

  return ((data ?? []) as unknown as RawCustomerRow[]).map(mapCustomerRowToOption);
}

export async function fetchInitialReceiptProducts(
  businessUnitId: string,
): Promise<ReceiptProductOption[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("products")
    .select("id,name,sku,sale_price")
    .eq("business_unit_id", businessUnitId)
    .eq("active", true)
    .is("deleted_at", null)
    .order("name")
    .limit(40);

  return (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    sale_price: Number(p.sale_price ?? 0),
  }));
}

function normalizeReceiptRow(row: Record<string, unknown>): ReceiptRecord {
  const itemsRaw = (row.receipt_items as Array<Record<string, unknown>> | undefined) ?? [];
  const items: ReceiptItemRecord[] = itemsRaw
    .map((item) => ({
      id: String(item.id),
      receipt_id: String(item.receipt_id),
      kind: item.kind as ReceiptItemRecord["kind"],
      description: String(item.description ?? ""),
      brand: (item.brand as string | null) ?? null,
      model: (item.model as string | null) ?? null,
      color: (item.color as string | null) ?? null,
      ram: (item.ram as string | null) ?? null,
      storage: (item.storage as string | null) ?? null,
      imei1: (item.imei1 as string | null) ?? null,
      imei2: (item.imei2 as string | null) ?? null,
      serial: (item.serial as string | null) ?? null,
      condition: (item.condition as ReceiptItemRecord["condition"]) ?? "NEW",
      quantity: Number(item.quantity ?? 1),
      unit_price: Number(item.unit_price ?? 0),
      discount: Number(item.discount ?? 0),
      total: Number(item.total ?? 0),
      position: Number(item.position ?? 0),
      product_id: (item.product_id as string | null) ?? null,
    }))
    .sort((a, b) => a.position - b.position);

  const rawIssuer = (row.issuer_snapshot as Record<string, unknown> | null) ?? {};
  const issuer_snapshot: ReceiptIssuerSnapshot = {
    name: typeof rawIssuer.name === "string" && rawIssuer.name ? rawIssuer.name : DEFAULT_MH_ISSUER.name,
    document:
      typeof rawIssuer.document === "string" && rawIssuer.document
        ? rawIssuer.document
        : DEFAULT_MH_ISSUER.document,
    address:
      typeof rawIssuer.address === "string" && rawIssuer.address
        ? rawIssuer.address
        : DEFAULT_MH_ISSUER.address,
    phone:
      typeof rawIssuer.phone === "string" && rawIssuer.phone
        ? rawIssuer.phone
        : DEFAULT_MH_ISSUER.phone,
    email: typeof rawIssuer.email === "string" ? rawIssuer.email : null,
    logo_url: typeof rawIssuer.logo_url === "string" ? rawIssuer.logo_url : null,
  };

  const paymentsRaw = Array.isArray(row.payments) ? (row.payments as ReceiptPaymentItem[]) : [];

  return {
    id: String(row.id),
    organization_id: String(row.organization_id),
    business_unit_id: String(row.business_unit_id),
    number: String(row.number),
    status: row.status === "CANCELLED" ? "CANCELLED" : "ISSUED",
    customer_id: (row.customer_id as string | null) ?? null,
    customer_name: String(row.customer_name ?? ""),
    customer_document: (row.customer_document as string | null) ?? null,
    customer_phone: (row.customer_phone as string | null) ?? null,
    customer_address: (row.customer_address as string | null) ?? null,
    issued_on: String(row.issued_on),
    city: String(row.city ?? "Maringá/PR"),
    discount: Number(row.discount ?? 0),
    total: Number(row.total ?? 0),
    payments: paymentsRaw.map((p) => ({
      method: p.method,
      amount: Number(p.amount ?? 0),
      installments: p.installments ?? null,
    })),
    amount_in_words: String(row.amount_in_words ?? ""),
    warranty_days: Number(row.warranty_days ?? 90),
    warranty_text: String(row.warranty_text ?? ""),
    notes: (row.notes as string | null) ?? null,
    show_signatures: Boolean(row.show_signatures),
    source_type: (row.source_type as ReceiptRecord["source_type"]) ?? null,
    source_id: (row.source_id as string | null) ?? null,
    issuer_snapshot,
    printed_count: Number(row.printed_count ?? 0),
    last_printed_at: (row.last_printed_at as string | null) ?? null,
    cancelled_at: (row.cancelled_at as string | null) ?? null,
    cancelled_by: (row.cancelled_by as string | null) ?? null,
    cancellation_reason: (row.cancellation_reason as string | null) ?? null,
    created_by: String(row.created_by),
    created_at: String(row.created_at),
    created_by_name: (row.creator as { name?: string } | null)?.name ?? null,
    cancelled_by_name: (row.canceller as { name?: string } | null)?.name ?? null,
    items,
  };
}

export async function fetchReceiptById(
  receiptId: string,
  businessUnitId: string,
): Promise<ReceiptRecord | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("receipts")
    .select(
      "*,creator:profiles!receipts_created_by_fkey(name),canceller:profiles!receipts_cancelled_by_fkey(name),receipt_items(*)",
    )
    .eq("id", receiptId)
    .eq("business_unit_id", businessUnitId)
    .maybeSingle();

  if (!data) return null;
  return normalizeReceiptRow(data as unknown as Record<string, unknown>);
}

export async function listReceipts(params: {
  businessUnitId: string;
  q?: string;
  from?: string;
  to?: string;
  status?: string;
  page?: number;
  canViewRevenue: boolean;
}) {
  const supabase = await createClient();
  const page = Math.max(1, params.page ?? 1);
  const perPage = 25;
  const search = params.q?.trim() ?? "";

  let matchedIdsByImei: string[] = [];
  const digitsOnly = onlyDigits(search);
  if (digitsOnly.length >= 6) {
    const { data: imeiRows } = await supabase
      .from("receipt_items")
      .select("receipt_id")
      .or(`imei1.ilike.%${digitsOnly}%,imei2.ilike.%${digitsOnly}%`)
      .limit(100);
    matchedIdsByImei = Array.from(new Set((imeiRows ?? []).map((r) => String(r.receipt_id))));
  }

  let query = supabase
    .from("receipts")
    .select("*,receipt_items(*)", { count: "exact" })
    .eq("business_unit_id", params.businessUnitId)
    .order("issued_on", { ascending: false })
    .order("created_at", { ascending: false })
    .range((page - 1) * perPage, page * perPage - 1);

  if (params.from) query = query.gte("issued_on", params.from);
  if (params.to) query = query.lte("issued_on", params.to);
  if (params.status === "ISSUED" || params.status === "CANCELLED") {
    query = query.eq("status", params.status);
  }

  if (search) {
    const safeTerm = search.replace(/[,%()*\\]/g, " ").replace(/\s+/g, " ").trim();
    const clauses: string[] = [];
    if (safeTerm) {
      clauses.push(`number.ilike.%${safeTerm}%`);
      clauses.push(`customer_name.ilike.%${safeTerm}%`);
      clauses.push(`customer_document.ilike.%${safeTerm}%`);
    }
    if (digitsOnly.length >= 3 && digitsOnly !== safeTerm) {
      clauses.push(`customer_document.ilike.%${digitsOnly}%`);
    }
    if (matchedIdsByImei.length > 0) {
      clauses.push(`id.in.(${matchedIdsByImei.join(",")})`);
    }
    if (clauses.length > 0) {
      query = query.or(clauses.join(","));
    }
  }

  const { data, count } = await query;
  const receipts = ((data ?? []) as unknown as Array<Record<string, unknown>>).map(normalizeReceiptRow);

  const periodSummary = { totalIssued: 0, countIssued: 0, countCancelled: 0 };
  if (params.canViewRevenue) {
    let summaryQuery = supabase
      .from("receipts")
      .select("status,total")
      .eq("business_unit_id", params.businessUnitId);
    if (params.from) summaryQuery = summaryQuery.gte("issued_on", params.from);
    if (params.to) summaryQuery = summaryQuery.lte("issued_on", params.to);
    const { data: summaryRows } = await summaryQuery.limit(2000);
    for (const row of summaryRows ?? []) {
      if (row.status === "CANCELLED") {
        periodSummary.countCancelled += 1;
      } else {
        periodSummary.countIssued += 1;
        periodSummary.totalIssued += Number(row.total ?? 0);
      }
    }
  }

  return {
    receipts,
    total: count ?? 0,
    page,
    periodSummary,
  };
}

export async function buildPrefillFromDuplicate(
  receiptId: string,
  businessUnitId: string,
): Promise<ReceiptDraftPrefill | null> {
  const receipt = await fetchReceiptById(receiptId, businessUnitId);
  if (!receipt) return null;

  let customer: ReceiptCustomerOption | null = null;
  if (receipt.customer_id) {
    const supabase = await createClient();
    const { data: custRow } = await supabase
      .from("customers")
      .select(
        "id,name,document,phone,whatsapp,customer_addresses(zip_code,street,number,complement,neighborhood,city,state,is_primary)",
      )
      .eq("id", receipt.customer_id)
      .eq("business_unit_id", businessUnitId)
      .is("deleted_at", null)
      .maybeSingle();
    if (custRow) {
      customer = mapCustomerRowToOption(custRow as unknown as RawCustomerRow);
    }
  }

  return {
    source_type: null,
    source_id: null,
    customer,
    customer_name: receipt.customer_name,
    customer_document: receipt.customer_document ?? "",
    customer_phone: receipt.customer_phone ?? "",
    customer_address: receipt.customer_address ?? "",
    discount: receipt.discount,
    warranty_days: receipt.warranty_days,
    warranty_text: receipt.warranty_text || buildDefaultWarrantyText(receipt.warranty_days),
    notes: receipt.notes ?? "",
    city: receipt.city || "Maringá/PR",
    show_signatures: receipt.show_signatures,
    items: receipt.items.map((item) => ({
      kind: item.kind,
      description: item.description,
      brand: item.brand ?? "",
      model: item.model ?? "",
      color: item.color ?? "",
      ram: item.ram ?? "",
      storage: item.storage ?? "",
      imei1: "",
      imei2: "",
      serial: "",
      condition: item.condition,
      quantity: item.quantity,
      unit_price: item.unit_price.toFixed(2).replace(".", ","),
      discount: item.discount > 0 ? item.discount.toFixed(2).replace(".", ",") : "",
      product_id: item.product_id,
    })),
    payments: receipt.payments,
  };
}

export async function buildPrefillFromSource(
  fromParam: string,
  businessUnitId: string,
): Promise<ReceiptDraftPrefill | null> {
  const supabase = await createClient();

  if (fromParam.startsWith("os:")) {
    const osId = fromParam.slice(3).trim();
    const { data: os } = await supabase
      .from("service_orders")
      .select(
        "id,number,customer_id,equipment_name,brand_name,model_name,imei,serial_number,color,discount,total",
      )
      .eq("id", osId)
      .eq("business_unit_id", businessUnitId)
      .maybeSingle();

    if (!os) return null;

    const [{ data: custRow }, { data: services }, { data: parts }] = await Promise.all([
      supabase
        .from("customers")
        .select(
          "id,name,document,phone,whatsapp,customer_addresses(zip_code,street,number,complement,neighborhood,city,state,is_primary)",
        )
        .eq("id", os.customer_id)
        .eq("business_unit_id", businessUnitId)
        .is("deleted_at", null)
        .maybeSingle(),
      supabase
        .from("service_order_services")
        .select("description,quantity,unit_price,discount")
        .eq("service_order_id", osId)
        .is("removed_at", null)
        .order("created_at"),
      supabase
        .from("service_order_parts")
        .select("product_id,product_name,quantity,unit_price,discount")
        .eq("service_order_id", osId)
        .is("removed_at", null)
        .order("created_at"),
    ]);

    const customer = custRow ? mapCustomerRowToOption(custRow as unknown as RawCustomerRow) : null;
    const draftItems: ReceiptDraftPrefill["items"] = [];

    for (const s of services ?? []) {
      draftItems.push({
        kind: "SERVICE",
        description: s.description,
        brand: os.brand_name ?? "",
        model: os.model_name ?? "",
        color: os.color ?? "",
        ram: "",
        storage: "",
        imei1: validateImeiLuhn(os.imei) ? onlyDigits(os.imei) : "",
        imei2: "",
        serial: os.serial_number ?? "",
        condition: "NEW",
        quantity: Number(s.quantity ?? 1),
        unit_price: Number(s.unit_price ?? 0).toFixed(2).replace(".", ","),
        discount: Number(s.discount ?? 0) > 0 ? Number(s.discount).toFixed(2).replace(".", ",") : "",
        product_id: null,
      });
    }

    for (const p of parts ?? []) {
      draftItems.push({
        kind: "PART",
        description: p.product_name,
        brand: "",
        model: "",
        color: "",
        ram: "",
        storage: "",
        imei1: "",
        imei2: "",
        serial: "",
        condition: "NEW",
        quantity: Number(p.quantity ?? 1),
        unit_price: Number(p.unit_price ?? 0).toFixed(2).replace(".", ","),
        discount: Number(p.discount ?? 0) > 0 ? Number(p.discount).toFixed(2).replace(".", ",") : "",
        product_id: p.product_id ?? null,
      });
    }

    if (draftItems.length === 0) {
      draftItems.push({
        kind: "SERVICE",
        description: `Serviço O.S. ${os.number} · ${os.equipment_name}`,
        brand: os.brand_name ?? "",
        model: os.model_name ?? "",
        color: os.color ?? "",
        ram: "",
        storage: "",
        imei1: validateImeiLuhn(os.imei) ? onlyDigits(os.imei) : "",
        imei2: "",
        serial: os.serial_number ?? "",
        condition: "NEW",
        quantity: 1,
        unit_price: Number(os.total ?? 0).toFixed(2).replace(".", ","),
        discount: "",
        product_id: null,
      });
    }

    const totalNum = Math.max(0, Number(os.total ?? 0));
    return {
      source_type: "SERVICE_ORDER",
      source_id: os.id,
      customer,
      customer_name: customer?.name ?? "",
      customer_document: customer?.document ?? "",
      customer_phone: customer?.whatsapp || customer?.phone || "",
      customer_address: customer?.addressSummary ?? "",
      discount: Number(os.discount ?? 0),
      warranty_days: 90,
      warranty_text: buildDefaultWarrantyText(90),
      notes: `Referente à O.S. ${os.number}`,
      city: "Maringá/PR",
      show_signatures: false,
      items: draftItems,
      payments: [{ method: "PIX", amount: totalNum }],
    };
  }

  if (fromParam.startsWith("sale:")) {
    const saleId = fromParam.slice(5).trim();
    const { data: sale } = await supabase
      .from("sales")
      .select("id,number,customer_id,discount,total,notes")
      .eq("id", saleId)
      .eq("business_unit_id", businessUnitId)
      .maybeSingle();

    if (!sale) return null;

    const [{ data: custRow }, { data: saleItems }, { data: payments }] = await Promise.all([
      sale.customer_id
        ? supabase
            .from("customers")
            .select(
              "id,name,document,phone,whatsapp,customer_addresses(zip_code,street,number,complement,neighborhood,city,state,is_primary)",
            )
            .eq("id", sale.customer_id)
            .eq("business_unit_id", businessUnitId)
            .is("deleted_at", null)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from("sale_items")
        .select("product_id,product_name,quantity,unit_price,discount")
        .eq("sale_id", saleId)
        .order("product_name"),
      supabase.from("payments").select("method,amount").eq("sale_id", saleId),
    ]);

    const customer = custRow ? mapCustomerRowToOption(custRow as unknown as RawCustomerRow) : null;
    const draftItems: ReceiptDraftPrefill["items"] = (saleItems ?? []).map((item) => ({
      kind: "OTHER",
      description: item.product_name,
      brand: "",
      model: "",
      color: "",
      ram: "",
      storage: "",
      imei1: "",
      imei2: "",
      serial: "",
      condition: "NEW",
      quantity: Number(item.quantity ?? 1),
      unit_price: Number(item.unit_price ?? 0).toFixed(2).replace(".", ","),
      discount: Number(item.discount ?? 0) > 0 ? Number(item.discount).toFixed(2).replace(".", ",") : "",
      product_id: item.product_id ?? null,
    }));

    const mappedPayments: ReceiptPaymentItem[] = (payments ?? [])
      .filter((p) => ["CASH", "PIX", "DEBIT_CARD", "CREDIT_CARD", "BANK_TRANSFER"].includes(p.method))
      .map((p) => ({
        method: p.method as ReceiptPaymentItem["method"],
        amount: Number(p.amount ?? 0),
      }));

    return {
      source_type: "SALE",
      source_id: sale.id,
      customer,
      customer_name: customer?.name ?? "Consumidor final",
      customer_document: customer?.document ?? "",
      customer_phone: customer?.whatsapp || customer?.phone || "",
      customer_address: customer?.addressSummary ?? "",
      discount: Number(sale.discount ?? 0),
      warranty_days: 90,
      warranty_text: buildDefaultWarrantyText(90),
      notes: sale.notes ?? `Referente à venda ${sale.number}`,
      city: "Maringá/PR",
      show_signatures: false,
      items: draftItems,
      payments:
        mappedPayments.length > 0
          ? mappedPayments
          : [{ method: "PIX", amount: Number(sale.total ?? 0) }],
    };
  }

  return null;
}

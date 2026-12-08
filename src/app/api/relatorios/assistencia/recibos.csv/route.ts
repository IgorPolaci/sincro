import { z } from "zod";
import { hasAccess } from "@/lib/access";
import { maskDocument } from "@/lib/br-documents";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import { maskImei } from "@/features/receipts/imei";
import {
  RECEIPT_PAYMENT_LABELS,
  buildReceiptItemSummary,
  type ReceiptBodyItem,
  type ReceiptPaymentMethod,
} from "@/features/receipts/receipt-text";

const querySchema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
    status: z.enum(["ALL", "ISSUED", "CANCELLED"]).optional().default("ALL"),
  })
  .refine((v) => v.from <= v.to);

type CsvReceiptRow = {
  id: string;
  number: string;
  status: string;
  issued_on: string;
  customer_name: string;
  customer_document: string | null;
  total: number | string;
  discount: number | string;
  warranty_days: number;
  payments: Array<{ method: string; amount: number; installments?: number | null }> | null;
  receipt_items: Array<ReceiptBodyItem> | null;
};

export async function GET(request: Request) {
  if (!(await hasAccess("report.view"))) {
    return new Response("Acesso negado", { status: 403 });
  }

  const [supabase, { current }] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return new Response("Selecione a unidade Assistência Técnica", { status: 400 });
  }

  const parsed = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) {
    return new Response("Filtros inválidos", { status: 400 });
  }

  const audit = await supabase.rpc("record_report_export", {
    p_report: "assistencia_recibos",
    p_filters: {
      business_unit_id: current.id,
      from: parsed.data.from,
      to: parsed.data.to,
      status: parsed.data.status,
    },
  });
  if (audit.error) {
    return new Response("Acesso negado", { status: 403 });
  }

  let query = supabase
    .from("receipts")
    .select(
      "id,number,status,issued_on,customer_name,customer_document,total,discount,warranty_days,payments,receipt_items(kind,description,brand,model,color,ram,storage,imei1,imei2,serial,condition,quantity,unit_price,discount,total)",
    )
    .eq("business_unit_id", current.id)
    .gte("issued_on", parsed.data.from)
    .lte("issued_on", parsed.data.to)
    .order("issued_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(2000);

  if (parsed.data.status !== "ALL") {
    query = query.eq("status", parsed.data.status);
  }

  const { data, error } = await query;
  if (error) {
    return new Response("Falha na leitura dos recibos para exportação", { status: 500 });
  }

  const rows = ((data ?? []) as unknown as CsvReceiptRow[]).map((row) => {
    const items = row.receipt_items ?? [];
    const imeiList = items
      .flatMap((i) => [maskImei(i.imei1), maskImei(i.imei2)])
      .filter(Boolean)
      .join(" / ");
    const paymentsText = (row.payments ?? [])
      .map((p) => RECEIPT_PAYMENT_LABELS[p.method as ReceiptPaymentMethod] ?? p.method)
      .join(" + ");

    return [
      row.number,
      row.issued_on,
      row.status === "CANCELLED" ? "Cancelado" : "Emitido",
      row.customer_name,
      maskDocument(row.customer_document),
      buildReceiptItemSummary(items),
      imeiList,
      paymentsText,
      String(Number(row.discount ?? 0).toFixed(2)),
      String(Number(row.total ?? 0).toFixed(2)),
      String(row.warranty_days ?? 0),
    ];
  });

  return buildCsvResponse(
    [
      "Número",
      "Data",
      "Status",
      "Cliente",
      "CPF/CNPJ",
      "Resumo dos itens",
      "IMEI (mascarado)",
      "Pagamento",
      "Desconto",
      "Total",
      "Garantia (dias)",
    ],
    rows,
    `recibos-${parsed.data.from}-${parsed.data.to}.csv`,
  );
}

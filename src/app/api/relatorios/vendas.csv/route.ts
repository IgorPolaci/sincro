import { z } from "zod";
import {
  attachBillingDates,
  chunkIds,
  isDateInPeriod,
  resolveAuthorizedReportScope,
  type ReportServiceOrder,
  type ReportServiceOrderStatusHistory,
} from "@/features/reports/calculate";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasAccess } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";

const schema = z
  .object({
    from: z.iso.date(),
    to: z.iso.date(),
  })
  .refine((value) => value.from <= value.to);

type ExportRow = {
  source: "PDV" | "O.S." | "DELIVERY";
  number: string;
  status: string;
  total: number | string;
  date: string;
  business_unit_id: string;
};

function logCsvQueryError(
  table: string,
  error: { code?: string | null; message?: string | null },
) {
  console.error("[relatorios/csv] Falha na consulta", {
    table,
    code: error.code ?? "UNKNOWN",
    message: error.message ?? "Erro desconhecido",
  });
}

export async function GET(request: Request) {
  if (!(await hasAccess("report.view"))) {
    return new Response("Acesso negado", { status: 403 });
  }

  const parsed = schema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return new Response("Filtros inválidos", { status: 400 });

  const [supabase, { current, units }] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
  ]);

  const reportScope = resolveAuthorizedReportScope({
    scope: "current",
    current,
    units,
  });

  const selectedUnit = reportScope.selectedUnit;
  if (!selectedUnit) return new Response("Unidade não encontrada", { status: 400 });

  const unitId = selectedUnit.id;
  const fromIso = `${parsed.data.from}T00:00:00-03:00`;
  const toIso = `${parsed.data.to}T23:59:59.999-03:00`;

  const audit = await supabase.rpc("record_report_export", {
    p_report: "vendas",
    p_filters: {
      from: parsed.data.from,
      to: parsed.data.to,
      business_unit_id: unitId,
    },
  });
  if (audit.error) return new Response("Acesso negado", { status: 403 });

  const rows: ExportRow[] = [];

  if (selectedUnit.type === "TECHNICAL_ASSISTANCE") {
    const [salesResult, osResult, billedStatusResult] = await Promise.all([
      supabase
        .from("sales")
        .select("number,status,total,created_at,business_unit_id")
        .eq("business_unit_id", unitId)
        .gte("created_at", fromIso)
        .lte("created_at", toIso)
        .order("created_at"),
      supabase
        .from("service_orders")
        .select("id,number,total,business_unit_id,created_at,updated_at,service_order_statuses!inner(code)")
        .eq("business_unit_id", unitId)
        .in("service_order_statuses.code", ["FATURADO", "FECHADO"]),
      supabase
        .from("service_order_statuses")
        .select("id")
        .eq("business_unit_id", unitId)
        .eq("code", "FATURADO")
        .maybeSingle(),
    ]);

    if (salesResult.error) {
      logCsvQueryError("sales", salesResult.error);
      return new Response("Falha na leitura dos dados para exportação", { status: 500 });
    }
    if (osResult.error) {
      logCsvQueryError("service_orders", osResult.error);
      return new Response("Falha na leitura dos dados para exportação", { status: 500 });
    }
    if (billedStatusResult.error) {
      logCsvQueryError("service_order_statuses", billedStatusResult.error);
      return new Response("Falha na leitura dos dados para exportação", { status: 500 });
    }

    for (const row of salesResult.data ?? []) {
      rows.push({
        source: "PDV",
        number: row.number,
        status: row.status,
        total: row.total,
        date: row.created_at,
        business_unit_id: row.business_unit_id,
      });
    }

    type ExportServiceOrder = ReportServiceOrder & { number: string; status_code: string };
    const mappedServiceOrders: ExportServiceOrder[] = (
      (osResult.data ?? []) as unknown as Array<{
        id: string;
        number: string;
        total: number | string;
        business_unit_id: string;
        created_at: string;
        updated_at?: string | null;
        service_order_statuses: { code: string };
      }>
    ).map((os) => ({
      id: os.id,
      number: os.number,
      total: os.total,
      business_unit_id: os.business_unit_id,
      status_code: os.service_order_statuses.code,
      created_at: os.created_at,
      updated_at: os.updated_at,
    }));

    const billedStatusId = billedStatusResult.data?.id;
    let enrichedServiceOrders: Array<ExportServiceOrder & { history_billed_at: string | null }> = [];

    if (mappedServiceOrders.length > 0 && billedStatusId) {
      const batches = chunkIds(
        mappedServiceOrders.map((os) => os.id),
        200,
      );
      const historyResults = await Promise.all(
        batches.map((batch) =>
          supabase
            .from("service_order_status_history")
            .select("service_order_id,changed_at")
            .eq("business_unit_id", unitId)
            .eq("to_status_id", billedStatusId)
            .in("service_order_id", batch),
        ),
      );

      const historyRows: ReportServiceOrderStatusHistory[] = [];
      for (const historyResult of historyResults) {
        if (historyResult.error) {
          logCsvQueryError("service_order_status_history", historyResult.error);
          return new Response("Falha na leitura dos dados para exportação", { status: 500 });
        }
        for (const row of historyResult.data ?? []) {
          historyRows.push({
            service_order_id: row.service_order_id,
            changed_at: row.changed_at,
          });
        }
      }

      enrichedServiceOrders = attachBillingDates(mappedServiceOrders, historyRows);
    }

    for (const os of enrichedServiceOrders) {
      if (!os.history_billed_at) continue;
      if (!isDateInPeriod(os.history_billed_at, parsed.data.from, parsed.data.to)) continue;
      rows.push({
        source: "O.S.",
        number: os.number,
        status: os.status_code,
        total: os.total ?? 0,
        date: os.history_billed_at,
        business_unit_id: os.business_unit_id,
      });
    }
  } else {
    const [salesResult, ordersResult] = await Promise.all([
      supabase
        .from("sales")
        .select("number,status,total,created_at,business_unit_id")
        .eq("business_unit_id", unitId)
        .gte("created_at", fromIso)
        .lte("created_at", toIso)
        .order("created_at"),
      supabase
        .from("online_orders")
        .select("number,status,total,delivered_at,created_at,business_unit_id")
        .eq("business_unit_id", unitId)
        .eq("status", "DELIVERED")
        .gte("delivered_at", fromIso)
        .lte("delivered_at", toIso)
        .order("delivered_at"),
    ]);

    if (salesResult.error) {
      logCsvQueryError("sales", salesResult.error);
      return new Response("Falha na leitura dos dados para exportação", { status: 500 });
    }
    if (ordersResult.error) {
      logCsvQueryError("online_orders", ordersResult.error);
      return new Response("Falha na leitura dos dados para exportação", { status: 500 });
    }

    for (const row of salesResult.data ?? []) {
      rows.push({
        source: "PDV",
        number: row.number,
        status: row.status,
        total: row.total,
        date: row.created_at,
        business_unit_id: row.business_unit_id,
      });
    }

    for (const row of ordersResult.data ?? []) {
      rows.push({
        source: "DELIVERY",
        number: row.number,
        status: row.status,
        total: row.total,
        date: row.delivered_at ?? row.created_at,
        business_unit_id: row.business_unit_id,
      });
    }
  }

  rows.sort((a, b) => a.date.localeCompare(b.date));

  const unitNames = new Map(units.map((unit) => [unit.id, unit.name]));
  const csv = [
    ["Origem", "Número", "Unidade", "Status", "Data", "Total"],
    ...rows.map((row) => [
      row.source,
      row.number,
      unitNames.get(row.business_unit_id) ?? selectedUnit.name,
      row.status,
      row.date,
      String(row.total),
    ]),
  ]
    .map((line) => line.map(csvCell).join(";"))
    .join("\r\n");

  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vendas-${parsed.data.from}-${parsed.data.to}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

function csvCell(value: string) {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

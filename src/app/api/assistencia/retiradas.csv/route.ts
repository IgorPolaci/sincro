import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { contactPhone } from "@/lib/whatsapp";
import { READY_STATUS_CODES } from "@/features/service-orders/dashboard-config";
import { SP_TIMEZONE, daysBetween } from "@/features/service-orders/dashboard-utils";

type RawExportRow = {
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  ready_at: string | null;
  status_entered_at: string | null;
  created_at: string | null;
  total: number | null;
  advance_amount: number | null;
  customers: { name: string; phone: string | null; whatsapp: string | null } | null;
};

function csvCell(value: string) {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

function formatDateSP(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export async function GET() {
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

  const audit = await supabase.rpc("record_report_export", {
    p_report: "retiradas_pendentes",
    p_filters: {
      business_unit_id: current.id,
    },
  });
  if (audit.error) {
    return new Response("Acesso negado", { status: 403 });
  }

  const { data, error } = await supabase
    .from("service_order_lifecycle")
    .select(
      "number,equipment_name,model_name,ready_at,status_entered_at,created_at,total,advance_amount,customers(name,phone,whatsapp)",
    )
    .eq("business_unit_id", current.id)
    .in("status_code", [...READY_STATUS_CODES])
    .order("ready_at", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: true })
    .limit(1000);

  if (error) {
    return new Response("Falha na leitura dos dados para exportação", { status: 500 });
  }

  const now = new Date();
  const rows = ((data ?? []) as unknown as RawExportRow[]).sort((a, b) => {
    const aDate = a.ready_at ?? a.status_entered_at ?? a.created_at ?? "";
    const bDate = b.ready_at ?? b.status_entered_at ?? b.created_at ?? "";
    return aDate.localeCompare(bDate);
  });

  const csv = [
    [
      "O.S.",
      "Cliente",
      "Telefone",
      "Aparelho",
      "Pronto em",
      "Dias parado",
      "Valor a receber",
    ],
    ...rows.map((row) => {
      const refDate = row.ready_at ?? row.status_entered_at ?? row.created_at;
      const daysWaiting = refDate ? Math.max(0, Math.floor(daysBetween(refDate, now))) : 0;
      const remaining = Math.max(0, Number(row.total ?? 0) - Number(row.advance_amount ?? 0));
      const phone =
        contactPhone({
          whatsapp: row.customers?.whatsapp,
          phone: row.customers?.phone,
        }) ??
        row.customers?.whatsapp ??
        row.customers?.phone ??
        "";
      const device = [row.equipment_name, row.model_name].filter(Boolean).join(" · ");

      return [
        row.number ?? "",
        row.customers?.name ?? "Cliente não identificado",
        phone,
        device,
        formatDateSP(refDate),
        String(daysWaiting),
        remaining.toFixed(2).replace(".", ","),
      ];
    }),
  ]
    .map((line) => line.map(csvCell).join(";"))
    .join("\r\n");

  const todaySlug = new Intl.DateTimeFormat("en-CA", {
    timeZone: SP_TIMEZONE,
  }).format(now);

  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="retiradas-pendentes-${todaySlug}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

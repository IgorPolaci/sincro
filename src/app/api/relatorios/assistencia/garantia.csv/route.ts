import { hasAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { DELIVERED_STATUS_CODES } from "@/features/service-orders/dashboard-config";
import { buildCsvResponse } from "@/features/service-orders/reports/csv";
import { parseAssistanceReportFilters } from "@/features/service-orders/reports/filters";
import {
  computeWarrantyRate,
  type WarrantyChildOrder,
  type WarrantyOriginalOrder,
} from "@/features/service-orders/reports/warranty";

type RawOriginalRow = {
  id: string | null;
  number: string | null;
  assigned_technician_id: string | null;
  delivered_at: string | null;
  profiles: { name: string } | null;
};

type RawChildRow = {
  id: string | null;
  number: string | null;
  warranty_reference_id: string | null;
  is_warranty: boolean | null;
  reported_defect: string | null;
  created_at: string | null;
  status_code: string | null;
  status_name: string | null;
  equipment_name: string | null;
  customers: { name: string } | null;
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

  const rawParams = Object.fromEntries(new URL(request.url).searchParams);
  const filters = parseAssistanceReportFilters(rawParams);

  const audit = await supabase.rpc("record_report_export", {
    p_report: "assistencia_garantia",
    p_filters: {
      business_unit_id: current.id,
      from: filters.from,
      to: filters.to,
      tecnico: filters.tecnico ?? null,
    },
  });
  if (audit.error) {
    return new Response("Acesso negado", { status: 403 });
  }

  let originalsQuery = supabase
    .from("service_order_lifecycle")
    .select("id,number,assigned_technician_id,delivered_at,profiles(name)")
    .eq("business_unit_id", current.id)
    .in("status_code", [...DELIVERED_STATUS_CODES])
    .gte("delivered_at", filters.fromIso)
    .lte("delivered_at", filters.toIso)
    .limit(2000);

  if (filters.tecnico) {
    originalsQuery =
      filters.tecnico === "none"
        ? originalsQuery.is("assigned_technician_id", null)
        : originalsQuery.eq("assigned_technician_id", filters.tecnico);
  }

  const [originalsRes, childrenRes] = await Promise.all([
    originalsQuery,
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,warranty_reference_id,is_warranty,reported_defect,created_at,status_code,status_name,equipment_name,customers(name)",
      )
      .eq("business_unit_id", current.id)
      .eq("is_warranty", true)
      .order("created_at", { ascending: false })
      .limit(1000),
  ]);

  if (originalsRes.error || childrenRes.error) {
    return new Response("Falha na leitura dos dados para exportação", { status: 500 });
  }

  const originals: WarrantyOriginalOrder[] = (
    (originalsRes.data ?? []) as unknown as RawOriginalRow[]
  )
    .filter((row) => Boolean(row.id && row.number))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      assigned_technician_id: row.assigned_technician_id,
      technician_name: row.profiles?.name ?? null,
      delivered_at: row.delivered_at,
    }));

  const warrantyChildren: WarrantyChildOrder[] = (
    (childrenRes.data ?? []) as unknown as RawChildRow[]
  )
    .filter((row) => Boolean(row.id && row.number && row.created_at))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      warranty_reference_id: row.warranty_reference_id,
      is_warranty: Boolean(row.is_warranty),
      reported_defect: row.reported_defect,
      created_at: row.created_at!,
      status_code: row.status_code,
      status_name: row.status_name,
      customer_name: row.customers?.name ?? null,
      equipment_name: row.equipment_name,
    }));

  const report = computeWarrantyRate({
    deliveredOriginals: originals,
    warrantyChildren,
    services: [],
  });

  const csvRows = report.pairs.map((pair) => [
    pair.childNumber,
    pair.originalNumber ?? "",
    pair.customerName,
    pair.equipmentName,
    pair.originalTechnicianName,
    pair.reasonLabel,
    pair.statusName,
    pair.daysToReturn !== null ? pair.daysToReturn.toFixed(1).replace(".", ",") : "",
  ]);

  return buildCsvResponse(
    [
      "O.S. Garantia",
      "O.S. Original",
      "Cliente",
      "Equipamento",
      "Técnico original",
      "Motivo",
      "Status",
      "Dias até retorno",
    ],
    csvRows,
    `garantia-${filters.from}-${filters.to}.csv`,
  );
}

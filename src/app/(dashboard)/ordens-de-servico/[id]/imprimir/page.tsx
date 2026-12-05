import { notFound } from "next/navigation";
import { PrintToolbar } from "@/features/service-orders/print-toolbar";
import {
  ServiceOrderPrintSheet,
  type PrintCustomer,
  type PrintCustomerAddress,
  type PrintOrderItem,
  type PrintOrganization,
  type PrintUnitInfo,
} from "@/features/service-orders/print-sheet";
import { serviceOrderDocumentSchema } from "@/lib/validations/service-order";
import { createClient } from "@/lib/supabase/server";
import { requireAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";
import { normalizeBrandName } from "@/lib/brand";

export const dynamic = "force-dynamic";

export default async function PrintServiceOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ type?: string; format?: string }>;
}) {
  await requireAccess("service_order.view");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const parsed = serviceOrderDocumentSchema.safeParse({
    serviceOrderId: id,
    type: query.type || "ENTRY",
    paperFormat: query.format || "A4",
  });
  if (!parsed.success) notFound();

  const [supabase, profile] = await Promise.all([createClient(), requireProfile()]);
  const { data: order } = await supabase
    .from("service_orders")
    .select(
      "*,customers(name,document,phone,whatsapp,email),attendant:profiles!service_orders_created_by_fkey(name),technician:profiles!service_orders_assigned_technician_id_fkey(name),service_order_statuses(name)",
    )
    .eq("id", id)
    .single();
  if (!order) notFound();

  const [{ data: orgRow }, { data: unitRow }, { data: addressRows }, { data: services }, { data: parts }] =
    await Promise.all([
      supabase
        .from("organizations")
        .select("name,legal_name,document,email,phone,logo_url")
        .eq("id", profile.organization_id)
        .maybeSingle(),
      supabase.from("business_units").select("name,settings").eq("id", order.business_unit_id).maybeSingle(),
      supabase
        .from("customer_addresses")
        .select("zip_code,street,number,complement,neighborhood,city,state")
        .eq("customer_id", order.customer_id)
        .order("is_primary", { ascending: false })
        .order("created_at")
        .limit(1),
      supabase
        .from("service_order_services")
        .select("id,description,quantity,unit_price,total")
        .eq("service_order_id", id)
        .is("removed_at", null)
        .order("created_at"),
      supabase
        .from("service_order_parts")
        .select("id,product_name,quantity,unit_price,total")
        .eq("service_order_id", id)
        .is("removed_at", null)
        .order("created_at"),
    ]);

  const fallbackOrg = profile.organizations as unknown as { name: string } | null;
  const rawOrganization = (orgRow as PrintOrganization | null) ?? {
    name: fallbackOrg?.name ?? "",
  };
  const organization: PrintOrganization = {
    ...rawOrganization,
    name: normalizeBrandName(rawOrganization.name),
    legal_name: rawOrganization.legal_name
      ? normalizeBrandName(rawOrganization.legal_name, rawOrganization.legal_name)
      : rawOrganization.legal_name,
  };
  const rawSettings =
    unitRow?.settings && typeof unitRow.settings === "object" && !Array.isArray(unitRow.settings)
      ? (unitRow.settings as Record<string, unknown>)
      : {};
  const unitInfo: PrintUnitInfo = {
    name: unitRow?.name ? normalizeBrandName(unitRow.name, unitRow.name) : null,
    tagline: typeof rawSettings.tagline === "string" ? rawSettings.tagline : null,
    address: typeof rawSettings.address === "string" ? rawSettings.address : null,
    stateRegistration:
      typeof rawSettings.state_registration === "string" ? rawSettings.state_registration : null,
  };

  const customer = order.customers as unknown as PrintCustomer;
  const orderWithProfiles = order as unknown as {
    attendant?: { name: string } | null;
    technician?: { name: string } | null;
    profiles?: { name: string } | null;
    service_order_statuses?: { name: string } | null;
  };
  const status = orderWithProfiles.service_order_statuses;
  const address = ((addressRows as PrintCustomerAddress[] | null)?.[0] ?? null) as PrintCustomerAddress;

  const printedAt = new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());

  return (
    <div className="print-document">
      <PrintToolbar orderNumber={order.number} />
      <ServiceOrderPrintSheet
        organization={organization}
        unitInfo={unitInfo}
        customer={customer}
        address={address}
        order={{
          id: order.id,
          number: order.number,
          created_at: order.created_at,
          equipment_name: order.equipment_name,
          brand_name: order.brand_name,
          model_name: order.model_name,
          serial_number: order.serial_number,
          imei: order.imei,
          color: order.color,
          voltage: order.voltage,
          invoice_number: order.invoice_number,
          accessories: order.accessories,
          reported_defect: order.reported_defect,
          visible_damage: order.visible_damage,
          general_notes: order.general_notes,
          service_total: order.service_total,
          parts_total: order.parts_total,
          discount: order.discount,
          total: order.total,
          advance_amount: order.advance_amount,
          warranty_until: order.warranty_until,
          statusName: status?.name ?? "Aberta",
          attendantName: orderWithProfiles.attendant?.name ?? orderWithProfiles.profiles?.name ?? null,
          technicianName: orderWithProfiles.technician?.name ?? orderWithProfiles.profiles?.name ?? null,
        }}
        services={(services ?? []) as PrintOrderItem[]}
        parts={(parts ?? []) as PrintOrderItem[]}
        documentType={parsed.data.type}
        paperFormat={parsed.data.paperFormat}
        printedAt={printedAt}
      />
    </div>
  );
}

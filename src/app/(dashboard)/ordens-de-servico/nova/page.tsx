import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import type { ServiceCatalogOption } from "@/features/service-orders/catalog-actions";
import {
  ServiceOrderForm,
  type ServiceOrderProductOption,
} from "@/features/service-orders/service-order-form";
import { requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";

type RawProductRow = {
  id: string;
  name: string;
  sku: string;
  sale_price: number | string;
  inventory: { quantity: number | string }[];
};

export default async function NewServiceOrderPage() {
  await requireAccess("service_order.create");
  const [supabase, { current }] = await Promise.all([createClient(), getBusinessUnitContext()]);

  if (current?.type !== "TECHNICAL_ASSISTANCE") {
    return (
      <>
        <PageHeader title="Nova ordem de serviço" />
        <Card>
          <EmptyState
            title="Segmento incorreto"
            description="Selecione Assistência Técnica antes de abrir uma O.S."
          />
        </Card>
      </>
    );
  }

  const [{ data: customers }, { data: technicians }, { data: catalog }, { data: products }] =
    await Promise.all([
      supabase
        .from("customers")
        .select("id,name,document,phone,whatsapp")
        .eq("active", true)
        .is("deleted_at", null)
        .order("name")
        .limit(30),
      supabase.from("profiles").select("id,name").eq("active", true).order("name"),
      supabase
        .from("service_catalog")
        .select("id,name,description,price,warranty_days,position")
        .eq("active", true)
        .is("deleted_at", null)
        .order("position", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("products")
        .select("id,name,sku,sale_price,inventory!inner(quantity,business_unit_id)")
        .eq("inventory.business_unit_id", current.id)
        .gt("inventory.quantity", 0)
        .eq("active", true)
        .is("deleted_at", null)
        .order("name"),
    ]);

  const serviceCatalog: ServiceCatalogOption[] = (catalog ?? []).map((item) => ({
    id: item.id,
    name: item.name,
    description: item.description,
    price: Number(item.price ?? 0),
    warranty_days: Number(item.warranty_days ?? 90),
    position: Number(item.position ?? 0),
  }));

  const productOptions: ServiceOrderProductOption[] = (
    (products ?? []) as unknown as RawProductRow[]
  ).map((p) => ({
    id: p.id,
    name: p.name,
    sku: p.sku,
    sale_price: p.sale_price,
    stock: p.inventory[0]?.quantity ?? 0,
  }));

  return (
    <>
      <PageHeader
        title="Nova ordem de serviço"
        description="Registre a condição de entrada do equipamento com precisão."
      />
      <Card className="p-6">
        <ServiceOrderForm
          customers={customers ?? []}
          technicians={technicians ?? []}
          serviceCatalog={serviceCatalog}
          products={productOptions}
        />
      </Card>
    </>
  );
}

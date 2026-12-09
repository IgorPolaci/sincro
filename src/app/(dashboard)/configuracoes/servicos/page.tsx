import { PageHeader } from "@/components/shared/page-header";
import type { ServiceCatalogRow } from "@/features/service-orders/catalog-actions";
import { ServiceCatalogManager } from "@/features/service-orders/service-catalog-manager";
import { requireAccess } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Serviços e valores" };

export default async function ServiceCatalogPage() {
  await requireAccess("service_catalog.manage", { unitType: "TECHNICAL_ASSISTANCE" });
  const supabase = await createClient();

  const { data } = await supabase
    .from("service_catalog")
    .select("id,name,description,price,warranty_days,estimated_minutes,active,position")
    .is("deleted_at", null)
    .order("position", { ascending: true })
    .order("name", { ascending: true });

  const items: ServiceCatalogRow[] = (data ?? []).map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    price: Number(row.price ?? 0),
    warranty_days: Number(row.warranty_days ?? 90),
    estimated_minutes: row.estimated_minutes,
    active: Boolean(row.active),
    position: Number(row.position ?? 0),
  }));

  return (
    <>
      <PageHeader
        title="Serviços e valores"
        description="Cadastre serviços pré-definidos para preenchimento rápido na abertura e edição de O.S."
      />
      <ServiceCatalogManager initialItems={items} />
    </>
  );
}

import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";
import { PageHeader } from "@/components/shared/page-header";
import { SaleForm } from "@/features/sales/sale-form";

type ProductRow = { id: string; name: string; sku: string | null; barcode: string | null; sale_price: number | string };

export const metadata = { title: "Nova venda" };

export default async function NewSalePage() {
  await requireAccess("sale.create");
  const [supabase, { current }] = await Promise.all([createClient(), getBusinessUnitContext()]);
  const unitId = current?.id ?? "00000000-0000-0000-0000-000000000000";
  const [{ data: productRows }, { data: inventory }, { data: reservations }, { data: customers }] = await Promise.all([
    supabase
      .from("products")
      .select("id,name,sku,barcode,sale_price")
      .eq("business_unit_id", unitId)
      .eq("active", true)
      .eq("is_variation_parent", false)
      .is("deleted_at", null)
      .order("name"),
    supabase.from("inventory").select("product_id,quantity").eq("business_unit_id", unitId).gt("quantity", 0),
    supabase
      .from("inventory_reservations")
      .select("product_id,quantity")
      .eq("business_unit_id", unitId)
      .eq("status", "ACTIVE")
      .gt("expires_at", new Date().toISOString()),
    supabase
      .from("customers")
      .select("id,name")
      .eq("business_unit_id", unitId)
      .eq("active", true)
      .is("deleted_at", null)
      .order("name"),
  ]);
  const stocks = new Map((inventory ?? []).map((row) => [row.product_id, Number(row.quantity)]));
  const reservedMap = new Map<string, number>();
  for (const row of reservations ?? []) {
    reservedMap.set(row.product_id, (reservedMap.get(row.product_id) ?? 0) + Number(row.quantity));
  }
  const products = ((productRows ?? []) as ProductRow[]).flatMap((product) => {
    const physical = stocks.get(product.id) ?? 0;
    const available = Math.max(0, physical - (reservedMap.get(product.id) ?? 0));
    return available > 0 ? [{ ...product, stock: available }] : [];
  });

  return (
    <>
      <PageHeader
        title="Nova venda"
        description={`PDV de ${current?.name ?? "unidade não selecionada"}. Preços e estoque são confirmados no servidor.`}
      />
      <SaleForm products={products} customers={customers ?? []} />
    </>
  );
}

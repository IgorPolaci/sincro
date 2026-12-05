import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { ProductAccessoryToggle } from "@/features/products/product-accessory-toggle";
import { formatCurrency } from "@/lib/utils";

export default async function ProductDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireAccess("product.view");
  const [{ id }, { current }, supabase] = await Promise.all([
    params,
    getBusinessUnitContext(),
    createClient(),
  ]);

  if (!current) notFound();

  const { data } = await supabase
    .from("products")
    .select("*,inventory(quantity,business_unit_id),product_images(*)")
    .eq("id", id)
    .eq("business_unit_id", current.id)
    .maybeSingle();

  if (!data) notFound();

  const unitInventory = Array.isArray(data.inventory)
    ? data.inventory.find((inv: { business_unit_id?: string }) => inv.business_unit_id === current.id)
    : data.inventory;

  return (
    <>
      <PageHeader
        title={data.name}
        description={`SKU ${data.sku}`}
        action={<ProductAccessoryToggle productId={data.id} initialIsAccessory={Boolean(data.is_accessory)} />}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <p className="text-sm text-muted">Preço de venda</p>
          <p className="mt-2 text-2xl font-bold">{formatCurrency(data.sale_price)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-sm text-muted">Custo</p>
          <p className="mt-2 text-2xl font-bold">{formatCurrency(data.cost_price)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-sm text-muted">Estoque atual</p>
          <p className="mt-2 text-2xl font-bold">
            {unitInventory?.quantity ?? 0} {data.unit}
          </p>
        </Card>
      </div>
      <Card className="p-6">
        <h2 className="font-semibold">Dados do produto</h2>
        <p className="mt-3 text-sm text-muted">{data.description || "Sem descrição."}</p>
      </Card>
    </>
  );
}

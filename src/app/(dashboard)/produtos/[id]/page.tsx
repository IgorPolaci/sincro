import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasAccess, requireAccess } from "@/lib/access";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ProductAccessoryToggle } from "@/features/products/product-accessory-toggle";
import { formatCurrency } from "@/lib/utils";

export default async function ProductDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireAccess("product.view");
  const [{ id }, { current }, supabase, canManageDelivery] = await Promise.all([
    params,
    getBusinessUnitContext(),
    createClient(),
    hasAccess("ecommerce.manage", { unitType: "STORE_DELIVERY" }),
  ]);

  if (!current) notFound();

  const { data } = await supabase
    .from("products")
    .select("*,inventory(quantity,business_unit_id),product_images(*)")
    .eq("id", id)
    .eq("business_unit_id", current.id)
    .maybeSingle();

  if (!data) notFound();

  const listing =
    current.type === "STORE_DELIVERY" && canManageDelivery
      ? (
          await supabase
            .from("ecommerce_products")
            .select("id,display_name,slug,online_price,is_published")
            .eq("product_id", data.id)
            .eq("business_unit_id", current.id)
            .is("removed_at", null)
            .maybeSingle()
        ).data
      : null;

  const unitInventory = Array.isArray(data.inventory)
    ? data.inventory.find((inv: { business_unit_id?: string }) => inv.business_unit_id === current.id)
    : data.inventory;

  return (
    <>
      <PageHeader
        title={data.name}
        description={`SKU ${data.sku}`}
        backHref="/produtos"
        preferBackHref
        action={<ProductAccessoryToggle productId={data.id} initialIsAccessory={Boolean(data.is_accessory)} />}
      />
      <div className="grid gap-4 md:grid-cols-3">
        <Card className="p-5">
          <p className="text-muted text-sm">Preço de venda</p>
          <p className="mt-2 text-2xl font-bold">{formatCurrency(data.sale_price)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-muted text-sm">Custo</p>
          <p className="mt-2 text-2xl font-bold">{formatCurrency(data.cost_price)}</p>
        </Card>
        <Card className="p-5">
          <p className="text-muted text-sm">Estoque atual</p>
          <p className="mt-2 text-2xl font-bold">
            {unitInventory?.quantity ?? 0} {data.unit}
          </p>
        </Card>
      </div>
      <Card className="p-6">
        <h2 className="font-semibold">Dados internos do produto</h2>
        <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-muted">Código de barras</dt>
            <dd className="mt-1 font-medium">{data.barcode || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted">Localização</dt>
            <dd className="mt-1 font-medium">{data.location || "—"}</dd>
          </div>
          <div>
            <dt className="text-muted">Estoque mínimo</dt>
            <dd className="mt-1 font-medium">
              {data.minimum_stock} {data.unit}
            </dd>
          </div>
        </dl>
        <div className="mt-5 border-t pt-4">
          <p className="text-muted text-xs font-semibold uppercase">Descrição interna</p>
          <p className="text-muted mt-2 text-sm whitespace-pre-line">{data.description || "Sem descrição interna."}</p>
        </div>
      </Card>
      {listing && (
        <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-semibold">Loja online</h2>
              <Badge tone={listing.is_published ? "success" : "neutral"}>
                {listing.is_published ? "PUBLICADO" : "RASCUNHO"}
              </Badge>
            </div>
            <p className="text-muted mt-1 text-sm">
              {listing.display_name} · /{listing.slug} ·{" "}
              {listing.online_price !== null ? formatCurrency(listing.online_price) : "Usa preço de venda"}
            </p>
          </div>
          <Link
            href={`/ecommerce/produtos/${listing.id}`}
            className="rounded-lg border px-4 py-2 text-sm font-semibold hover:bg-slate-50"
          >
            Gerenciar na loja online
          </Link>
        </Card>
      )}
    </>
  );
}

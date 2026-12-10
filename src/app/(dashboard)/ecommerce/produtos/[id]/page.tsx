import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  EcommerceImageForm,
  EcommerceProductForm,
  EntityToggle,
  ProductSuggestionsForm,
} from "@/features/ecommerce/management-forms";
import { ComplementsManager, StoreProductInternalForm } from "@/features/ecommerce/store-product-editor";
import { ProductDeleteButton } from "@/features/products/product-delete-dialog";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasAccess, requireAccess } from "@/lib/access";
import { formatCurrency } from "@/lib/utils";

type Option = { id: string; name: string; price_delta: number | string; active: boolean };
type Group = {
  id: string;
  name: string;
  minimum_selections: number;
  maximum_selections: number;
  active: boolean;
  ecommerce_options: Option[];
};
type ImageRow = {
  id: string;
  storage_path: string;
  alt_text: string | null;
  is_primary: boolean;
  removed_at: string | null;
};
export default async function EcommerceProductPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAccess("ecommerce.manage", { unitType: "STORE_DELIVERY" });
  const { id } = await params;
  const [supabase, { current }] = await Promise.all([createClient(), getBusinessUnitContext()]);
  const unitId = current?.id ?? "00000000-0000-0000-0000-000000000000";
  const [
    { data: listing },
    { data: categories },
    { data: organizationId },
    { data: suggestionProducts },
    { data: suggestions },
    canViewInternalProduct,
    canAddInitialStock,
    canDeleteProduct,
    { data: variationRows },
    { data: candidateProducts },
    { data: activeVariationLinks },
    { data: publishedListings },
  ] = await Promise.all([
    supabase
      .from("ecommerce_products")
      .select(
        "*,products!inner(id,name,sku,barcode,location,minimum_stock,unit,cost_price,sale_price,is_accessory,is_variation_parent,description,category_id,business_unit_id),ecommerce_product_images(id,storage_path,alt_text,is_primary,removed_at),ecommerce_option_groups(id,name,minimum_selections,maximum_selections,active,deleted_at,ecommerce_options(id,name,price_delta,active,deleted_at))",
      )
      .eq("id", id)
      .eq("business_unit_id", unitId)
      .eq("products.business_unit_id", unitId)
      .is("removed_at", null)
      .maybeSingle(),
    supabase.from("product_categories").select("id,name").eq("active", true).is("deleted_at", null).order("name"),
    supabase.rpc("current_organization_id"),
    supabase
      .from("ecommerce_products")
      .select("id,display_name,products!inner(business_unit_id)")
      .eq("business_unit_id", unitId)
      .eq("products.business_unit_id", unitId)
      .is("removed_at", null)
      .neq("id", id)
      .order("display_name"),
    supabase
      .from("ecommerce_product_suggestions")
      .select("suggested_ecommerce_product_id")
      .eq("ecommerce_product_id", id)
      .eq("active", true),
    hasAccess("product.view"),
    hasAccess("inventory.entry", { businessUnitId: unitId }),
    hasAccess("product.delete", { businessUnitId: unitId }),
    supabase
      .from("ecommerce_product_variations")
      .select(
        "id,product_id,attribute_value,price_override,active,sort_order,products!inner(id,sku,barcode,minimum_stock,deleted_at)",
      )
      .eq("ecommerce_product_id", id)
      .eq("business_unit_id", unitId)
      .is("removed_at", null)
      .is("products.deleted_at", null)
      .order("sort_order")
      .order("attribute_value"),
    supabase
      .from("products")
      .select("id,name,sku,sale_price,inventory(quantity)")
      .eq("business_unit_id", unitId)
      .eq("active", true)
      .eq("is_variation_parent", false)
      .is("parent_product_id", null)
      .is("deleted_at", null)
      .order("name"),
    supabase
      .from("ecommerce_product_variations")
      .select("product_id")
      .eq("business_unit_id", unitId)
      .is("removed_at", null),
    supabase
      .from("ecommerce_products")
      .select("product_id")
      .eq("business_unit_id", unitId)
      .eq("is_published", true)
      .is("removed_at", null),
  ]);
  if (!listing || !organizationId) notFound();
  const product = listing.products as unknown as {
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    location: string | null;
    minimum_stock: number | string;
    unit: string;
    cost_price: number | string;
    sale_price: number | string;
    is_accessory: boolean;
    is_variation_parent: boolean;
    description: string | null;
    category_id: string | null;
  };
  const stockTargetIds = [product.id, ...(variationRows ?? []).map((v) => v.product_id)];
  const [{ data: inventoryRows }, { data: reservationRows }] = await Promise.all([
    supabase
      .from("inventory")
      .select("product_id,quantity")
      .eq("business_unit_id", unitId)
      .in("product_id", stockTargetIds),
    supabase
      .from("inventory_reservations")
      .select("product_id,quantity")
      .eq("business_unit_id", unitId)
      .in("product_id", stockTargetIds)
      .eq("status", "ACTIVE")
      .gt("expires_at", new Date().toISOString()),
  ]);
  const physMap = new Map<string, number>();
  for (const r of inventoryRows ?? []) physMap.set(r.product_id, Number(r.quantity ?? 0));
  const resMap = new Map<string, number>();
  for (const r of reservationRows ?? []) resMap.set(r.product_id, (resMap.get(r.product_id) ?? 0) + Number(r.quantity ?? 0));

  const savedVariations = (variationRows ?? []).map((v) => {
    const vp = v.products as unknown as { id: string; sku: string; barcode: string | null; minimum_stock: number | string };
    const phys = physMap.get(vp.id) ?? 0;
    const res = resMap.get(vp.id) ?? 0;
    return {
      id: v.id,
      product_id: vp.id,
      attribute_value: v.attribute_value,
      sku: vp.sku,
      barcode: vp.barcode,
      price_override: v.price_override,
      minimum_stock: vp.minimum_stock,
      physical_stock: phys,
      reserved_stock: res,
      available_stock: Math.max(0, phys - res),
      active: v.active,
    };
  });

  const excludedIds = new Set<string>([
    product.id,
    ...(activeVariationLinks ?? []).map((x) => x.product_id),
    ...(publishedListings ?? []).map((x) => x.product_id),
  ]);
  const linkableProducts = (candidateProducts ?? [])
    .filter((p) => !excludedIds.has(p.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      sale_price: p.sale_price,
      stock: Array.isArray(p.inventory) ? (p.inventory[0]?.quantity ?? 0) : 0,
    }));

  const rawGroups = (listing.ecommerce_option_groups ?? []) as unknown as Array<
    Omit<Group, "ecommerce_options"> & {
      deleted_at?: string | null;
      ecommerce_options: Array<Option & { deleted_at?: string | null }>;
    }
  >;
  const groups: Group[] = rawGroups
    .filter((g) => !g.deleted_at)
    .map((g) => ({
      ...g,
      ecommerce_options: (g.ecommerce_options ?? []).filter((op) => !op.deleted_at),
    }));
  const images = (listing.ecommerce_product_images ?? []) as ImageRow[];
  return (
    <>
      <PageHeader
        title={listing.display_name}
        description={`${product.sku} · cadastro-base: ${product.name}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={listing.is_published ? "success" : "neutral"}>
              {listing.is_published ? "PUBLICADO" : "RASCUNHO"}
            </Badge>
            {canDeleteProduct && (
              <ProductDeleteButton
                productId={product.id}
                variant="secondary"
                sizeClassName="h-9 px-3 text-xs text-red-600 border-red-200 hover:bg-red-50"
                redirectToOnSuccess="/ecommerce/produtos"
              />
            )}
          </div>
        }
      />
      <div className="grid gap-5 xl:grid-cols-[1fr_360px]">
        <div className="space-y-5">
          <Card className="p-6">
            <h2 className="mb-5 font-semibold">Cadastro interno e variações</h2>
            <StoreProductInternalForm
              product={product}
              hasVariations={Boolean(listing.has_variations || product.is_variation_parent)}
              variationAttributeName={listing.variation_attribute_name}
              savedVariations={savedVariations}
              linkableProducts={linkableProducts}
              canAddInitialStock={canAddInitialStock}
              physicalStock={physMap.get(product.id) ?? 0}
            />
          </Card>
          <Card className="p-6">
            <h2 className="mb-5 font-semibold">Conteúdo comercial e publicação</h2>
            <EcommerceProductForm listing={listing} categories={categories ?? []} />
          </Card>
          <Card>
            <div className="border-b px-5 py-4">
              <h2 className="font-semibold">Opções e complementos</h2>
              <p className="text-muted mt-1 text-xs">Ex.: voltagem, sabor, tamanho, adicionais ou embalagem.</p>
            </div>
            <div className="p-5">
              <ComplementsManager listingId={listing.id} groups={groups} />
            </div>
          </Card>
          <Card className="p-5">
            <h2 className="font-semibold">Produtos complementares</h2>
            <p className="text-muted mt-1 mb-4 text-xs">
              Sugestões exibidas no checkout quando este item estiver no carrinho.
            </p>
            <ProductSuggestionsForm
              listingId={listing.id}
              products={suggestionProducts ?? []}
              selectedIds={(suggestions ?? []).map((item) => item.suggested_ecommerce_product_id)}
            />
          </Card>
        </div>
        <aside className="space-y-5">
          <Card className="p-5">
            <h2 className="mb-4 font-semibold">Imagens do produto</h2>
            <div className="mb-5 grid grid-cols-2 gap-3">
              {images
                .filter((image) => !image.removed_at)
                .map((image) => {
                  const url = image.storage_path.startsWith("/")
                    ? image.storage_path
                    : supabase.storage.from("storefront-assets").getPublicUrl(image.storage_path).data.publicUrl;
                  return (
                    <div key={image.id}>
                      <div
                        className="aspect-square rounded-lg bg-slate-100 bg-cover bg-center"
                        style={{ backgroundImage: `url(${url})` }}
                      />
                      <div className="mt-1 flex items-center justify-between">
                        <span className="text-muted text-[10px]">{image.is_primary ? "PRINCIPAL" : "IMAGEM"}</span>
                        <EntityToggle id={image.id} entity="IMAGE" active />
                      </div>
                    </div>
                  );
                })}
            </div>
            <EcommerceImageForm listingId={listing.id} organizationId={organizationId} businessUnitId={unitId} />
          </Card>
          <Card className="p-5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold">Cadastro interno</p>
              {canViewInternalProduct && (
                <Link href={`/produtos/${product.id}`} className="text-primary text-xs font-semibold hover:underline">
                  Ver produto
                </Link>
              )}
            </div>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Preço de venda</dt>
                <dd className="font-bold">{formatCurrency(product.sale_price)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Preço de custo</dt>
                <dd className="font-medium">{formatCurrency(product.cost_price)}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Código de barras</dt>
                <dd className="font-medium">{product.barcode || "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Localização</dt>
                <dd className="font-medium">{product.location || "—"}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Estoque mínimo</dt>
                <dd className="font-medium">
                  {product.minimum_stock} {product.unit}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-muted">Classificação</dt>
                <dd className="font-medium">{product.is_accessory ? "Acessório" : "Produto padrão"}</dd>
              </div>
            </dl>
            {product.description && (
              <div className="mt-3 border-t pt-3">
                <p className="text-muted text-xs font-semibold uppercase">Descrição interna</p>
                <p className="text-muted mt-1 text-xs whitespace-pre-line">{product.description}</p>
              </div>
            )}
            <p className="text-muted mt-3 text-xs">O preço online pode ser diferente sem alterar o PDV.</p>
          </Card>
        </aside>
      </div>
    </>
  );
}

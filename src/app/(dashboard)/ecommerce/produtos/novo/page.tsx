import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { NewEcommerceProductForm } from "@/features/ecommerce/new-product-form";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasAccess, requireAccess } from "@/lib/access";

export default async function NewEcommerceProductPage({
  searchParams,
}: {
  searchParams: Promise<{ origem?: string }>;
}) {
  await Promise.all([
    requireAccess("ecommerce.manage", { unitType: "STORE_DELIVERY" }),
    requireAccess("product.create", { unitType: "STORE_DELIVERY" }),
  ]);
  const [{ origem }, supabase, { current }] = await Promise.all([
    searchParams,
    createClient(),
    getBusinessUnitContext(),
  ]);

  const origin = origem === "produtos" ? "produtos" : "ecommerce";
  const returnHref =
    origem === "produtos"
      ? "/produtos"
      : origem === "painel"
        ? "/ecommerce"
        : "/ecommerce/produtos";

  if (current?.type !== "STORE_DELIVERY")
    return (
      <>
        <PageHeader title="Cadastrar produto" backHref={returnHref} preferBackHref />
        <Card>
          <EmptyState title="Segmento incorreto" description="Selecione Loja e Delivery." />
        </Card>
      </>
    );

  const [{ data: categories }, { data: organizationId }, canAddInitialStock, { data: candidates }, { data: activeLinks }, { data: publishedListings }] =
    await Promise.all([
      supabase.from("product_categories").select("id,name").eq("active", true).is("deleted_at", null).order("name"),
      supabase.rpc("current_organization_id"),
      hasAccess("inventory.entry", { businessUnitId: current.id }),
      supabase
        .from("products")
        .select("id,name,sku,sale_price,inventory(quantity)")
        .eq("business_unit_id", current.id)
        .eq("active", true)
        .eq("is_variation_parent", false)
        .is("parent_product_id", null)
        .is("deleted_at", null)
        .order("name"),
      supabase
        .from("ecommerce_product_variations")
        .select("product_id")
        .eq("business_unit_id", current.id)
        .is("removed_at", null),
      supabase
        .from("ecommerce_products")
        .select("product_id")
        .eq("business_unit_id", current.id)
        .eq("is_published", true)
        .is("removed_at", null),
    ]);
  if (!organizationId) return null;

  const excludedIds = new Set<string>([
    ...(activeLinks ?? []).map((x) => x.product_id),
    ...(publishedListings ?? []).map((x) => x.product_id),
  ]);
  const linkableProducts = (candidates ?? [])
    .filter((p) => !excludedIds.has(p.id))
    .map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      sale_price: p.sale_price,
      stock: Array.isArray(p.inventory) ? (p.inventory[0]?.quantity ?? 0) : 0,
    }));

  return (
    <>
      <PageHeader
        title={origin === "produtos" ? "Novo produto da loja" : "Cadastrar produto do e-commerce"}
        description="Cadastro interno, imagens e publicação no site em um único fluxo."
        backHref={returnHref}
        preferBackHref
      />
      <Card className="p-6">
        <NewEcommerceProductForm
          categories={categories ?? []}
          linkableProducts={linkableProducts}
          organizationId={organizationId}
          businessUnitId={current.id}
          canManageStorefront
          canAddInitialStock={canAddInitialStock}
          returnHref={returnHref}
          origin={origin}
        />
      </Card>
    </>
  );
}

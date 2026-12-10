import Link from "next/link";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasAccess, requireAccess } from "@/lib/access";
import { PageHeader } from "@/components/shared/page-header";
import { SearchBar } from "@/components/shared/search-bar";
import { Pagination } from "@/components/shared/pagination";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { ProductTable, type ProductRow } from "@/features/products/product-table";

export const metadata = { title: "Produtos" };

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  await requireAccess("product.view");
  const [{ q = "", page = "1" }, supabase, { current }, canCreateProduct, canUpdateProduct, canDeleteProduct, canManageDelivery] =
    await Promise.all([
      searchParams,
      createClient(),
      getBusinessUnitContext(),
      hasAccess("product.create"),
      hasAccess("product.update"),
      hasAccess("product.delete"),
      hasAccess("ecommerce.manage", { unitType: "STORE_DELIVERY" }),
    ]);

  if (!current) {
    return (
      <>
        <PageHeader title="Produtos" description="Catálogo, preços e disponibilidade do ambiente ativo." />
        <Card className="p-10">
          <EmptyState title="Nenhum ambiente selecionado" description="Selecione uma unidade operacional para gerenciar o catálogo." />
        </Card>
      </>
    );
  }

  const currentPage = Math.max(1, Number(page) || 1);
  let query = supabase
    .from("products")
    .select("id,sku,name,sale_price,unit,active,is_accessory,is_variation_parent,parent_product_id,inventory(quantity)", {
      count: "exact",
    })
    .eq("business_unit_id", current.id)
    .is("deleted_at", null)
    .order("name")
    .range((currentPage - 1) * 25, currentPage * 25 - 1);

  if (q) {
    const term = q.replace(/[,%()]/g, "");
    query = query.or(`name.ilike.%${term}%,sku.ilike.%${term}%,barcode.ilike.%${term}%`);
  }

  const { data, count } = await query;

  const rawRows = (data ?? []) as unknown as ProductRow[];
  const parentIds = rawRows.filter((r) => r.is_variation_parent).map((r) => r.id);
  const allProductIds = rawRows.map((r) => r.id);

  const [{ data: childRows }, { data: listingRows }] = await Promise.all([
    parentIds.length > 0
      ? supabase
          .from("products")
          .select("parent_product_id,active,inventory(quantity)")
          .eq("business_unit_id", current.id)
          .in("parent_product_id", parentIds)
          .eq("active", true)
          .is("deleted_at", null)
      : Promise.resolve({ data: [] as Array<{ parent_product_id: string | null; inventory: { quantity: number }[] }> }),
    current.type === "STORE_DELIVERY" && allProductIds.length > 0
      ? supabase
          .from("ecommerce_products")
          .select("id,product_id")
          .eq("business_unit_id", current.id)
          .in("product_id", allProductIds)
          .is("removed_at", null)
      : Promise.resolve({ data: [] as Array<{ id: string; product_id: string }> }),
  ]);

  const derivedStockByParent = new Map<string, number>();
  for (const child of childRows ?? []) {
    if (!child.parent_product_id) continue;
    const qty = Array.isArray(child.inventory) ? Number(child.inventory[0]?.quantity ?? 0) : 0;
    derivedStockByParent.set(child.parent_product_id, (derivedStockByParent.get(child.parent_product_id) ?? 0) + qty);
  }
  const listingByProduct = new Map((listingRows ?? []).map((l) => [l.product_id, l.id]));

  const rows: ProductRow[] = rawRows.map((row) => {
    const parentTarget = row.parent_product_id ?? row.id;
    const listingId = listingByProduct.get(parentTarget);
    const editHref =
      current.type === "STORE_DELIVERY" && canManageDelivery && listingId
        ? `/ecommerce/produtos/${listingId}`
        : `/produtos/${row.id}`;
    return {
      ...row,
      derived_stock: derivedStockByParent.get(row.id) ?? 0,
      edit_href: editHref,
      can_edit: canUpdateProduct || (current.type === "STORE_DELIVERY" && canManageDelivery),
      can_delete: canDeleteProduct,
    };
  });

  const newProductHref =
    current.type === "STORE_DELIVERY" && canManageDelivery
      ? "/ecommerce/produtos/novo?origem=produtos"
      : "/produtos/novo";

  return (
    <>
      <PageHeader
        title="Produtos"
        description={`Catálogo, preços e estoque exclusivo de ${current.name}.`}
        action={
          canCreateProduct ? (
            <Link
              href={newProductHref}
              className="bg-primary inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              Novo produto
            </Link>
          ) : undefined
        }
      />
      <Card>
        <div className="p-4">
          <SearchBar placeholder="Nome, SKU ou código de barras" defaultValue={q} />
        </div>
        <ProductTable data={rows} />
        <Pagination page={currentPage} total={count ?? 0} q={q} />
      </Card>
    </>
  );
}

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
  const [{ q = "", page = "1" }, supabase, { current }, canCreateProduct, canManageDelivery] = await Promise.all([
    searchParams,
    createClient(),
    getBusinessUnitContext(),
    hasAccess("product.create"),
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
    .select("id,sku,name,sale_price,unit,active,is_accessory,inventory(quantity)", { count: "exact" })
    .eq("business_unit_id", current.id)
    .is("deleted_at", null)
    .order("name")
    .range((currentPage - 1) * 25, currentPage * 25 - 1);

  if (q) {
    const term = q.replace(/[,%()]/g, "");
    query = query.or(`name.ilike.%${term}%,sku.ilike.%${term}%,barcode.ilike.%${term}%`);
  }

  const { data, count } = await query;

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
        <ProductTable data={(data ?? []) as ProductRow[]} />
        <Pagination page={currentPage} total={count ?? 0} q={q} />
      </Card>
    </>
  );
}

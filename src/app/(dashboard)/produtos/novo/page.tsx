import { redirect } from "next/navigation";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { NewEcommerceProductForm } from "@/features/ecommerce/new-product-form";
import { ProductForm } from "@/features/products/product-form";
import { hasAccess, requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";

export default async function NewProduct() {
  await requireAccess("product.create");
  const [{ current }, canManageStorefront] = await Promise.all([
    getBusinessUnitContext(),
    hasAccess("ecommerce.manage", { unitType: "STORE_DELIVERY" }),
  ]);

  if (!current) {
    return (
      <>
        <PageHeader title="Novo produto" backHref="/produtos" preferBackHref />
        <Card>
          <EmptyState
            title="Nenhum ambiente selecionado"
            description="Selecione uma unidade operacional para cadastrar produtos."
          />
        </Card>
      </>
    );
  }

  if (current.type === "STORE_DELIVERY") {
    if (canManageStorefront) {
      redirect("/ecommerce/produtos/novo?origem=produtos");
    }

    const supabase = await createClient();
    const [{ data: organizationId }, canAddInitialStock] = await Promise.all([
      supabase.rpc("current_organization_id"),
      hasAccess("inventory.entry", { businessUnitId: current.id }),
    ]);
    if (!organizationId) return null;

    return (
      <>
        <PageHeader
          title="Novo produto"
          description="Cadastro interno para PDV e controle de estoque da loja."
          backHref="/produtos"
          preferBackHref
        />
        <Card className="p-6">
          <NewEcommerceProductForm
            categories={[]}
            organizationId={organizationId}
            businessUnitId={current.id}
            canManageStorefront={false}
            canAddInitialStock={canAddInitialStock}
            returnHref="/produtos"
            origin="produtos"
          />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Novo produto"
        description="Cadastre identificação, preços e controle mínimo."
        backHref="/produtos"
        preferBackHref
      />
      <Card className="p-6">
        <ProductForm />
      </Card>
    </>
  );
}

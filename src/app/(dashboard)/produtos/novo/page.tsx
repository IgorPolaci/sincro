import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { ProductForm } from "@/features/products/product-form";
import { requireAccess } from "@/lib/access";

export default async function NewProduct() {
  await requireAccess("product.create");
  return (
    <>
      <PageHeader title="Novo produto" description="Cadastre identificação, preços e controle mínimo." />
      <Card className="p-6">
        <ProductForm />
      </Card>
    </>
  );
}

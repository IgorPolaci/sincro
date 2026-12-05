import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { CustomerForm } from "@/features/customers/customer-form";
import { requireAccess } from "@/lib/access";

export const metadata = { title: "Novo cliente" };

export default async function NewCustomerPage() {
  await requireAccess("customer.create");
  return (
    <>
      <PageHeader title="Novo cliente" description="Preencha os dados principais. Endereços podem ser adicionados depois." />
      <Card className="p-6">
        <CustomerForm />
      </Card>
    </>
  );
}

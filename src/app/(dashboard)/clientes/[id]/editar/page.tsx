import { notFound } from "next/navigation";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/page-header";
import { CustomerForm } from "@/features/customers/customer-form";
import { requireAccess } from "@/lib/access";
import { UF_LIST, type Uf } from "@/lib/br-documents";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Editar cliente" };

type CustomerRow = {
  id: string;
  type: "PERSON" | "COMPANY";
  name: string;
  legal_name: string | null;
  document: string | null;
  phone: string | null;
  whatsapp: string | null;
  email: string | null;
  notes: string | null;
};

type AddressRow = {
  zip_code: string | null;
  street: string | null;
  number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
};

export default async function EditCustomerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAccess("customer.update");
  const [{ id }, { current }, supabase] = await Promise.all([
    params,
    getBusinessUnitContext(),
    createClient(),
  ]);

  if (!current) notFound();

  const { data: customer } = await supabase
    .from("customers")
    .select("id,type,name,legal_name,document,phone,whatsapp,email,notes")
    .eq("id", id)
    .eq("business_unit_id", current.id)
    .is("deleted_at", null)
    .maybeSingle();

  if (!customer) notFound();

  const { data: addressRows } = await supabase
    .from("customer_addresses")
    .select("zip_code,street,number,complement,neighborhood,city,state")
    .eq("customer_id", id)
    .order("is_primary", { ascending: false })
    .order("created_at")
    .limit(1);

  const row = customer as CustomerRow;
  const address = ((addressRows as AddressRow[] | null)?.[0] ?? null) as AddressRow | null;
  const normalizedState =
    address?.state && (UF_LIST as readonly string[]).includes(address.state.toUpperCase())
      ? (address.state.toUpperCase() as Uf)
      : "";

  return (
    <>
      <PageHeader
        title={`Editar · ${row.name}`}
        description="Atualize os dados cadastrais e o endereço principal do cliente."
      />
      <Card className="p-6">
        <CustomerForm
          mode="edit"
          customerId={row.id}
          initial={{
            type: row.type,
            name: row.name,
            legal_name: row.legal_name ?? "",
            document: row.document ?? "",
            phone: row.phone ?? "",
            whatsapp: row.whatsapp ?? "",
            email: row.email ?? "",
            notes: row.notes ?? "",
            address: {
              zip_code: address?.zip_code ?? "",
              street: address?.street ?? "",
              number: address?.number ?? "",
              complement: address?.complement ?? "",
              neighborhood: address?.neighborhood ?? "",
              city: address?.city ?? "",
              state: normalizedState,
            },
          }}
        />
      </Card>
    </>
  );
}

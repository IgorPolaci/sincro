import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { getMyPermissionSet, requireAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";
import { getBusinessUnitContext } from "@/lib/business-units";
import {
  buildPrefillFromDuplicate,
  buildPrefillFromSource,
  fetchInitialReceiptCustomers,
  fetchInitialReceiptProducts,
  fetchIssuerSnapshot,
} from "@/features/receipts/queries";
import { ReceiptWorkbench } from "@/features/receipts/receipt-workbench";

export const metadata = { title: "Novo recibo" };

export default async function NewReceiptPage({
  searchParams,
}: {
  searchParams: Promise<{ duplicate?: string; from?: string }>;
}) {
  await requireAccess("receipt.create");
  const [query, profile, { current }, permSet] = await Promise.all([
    searchParams,
    requireProfile(),
    getBusinessUnitContext(),
    getMyPermissionSet(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return (
      <>
        <PageHeader title="Novo recibo" />
        <Card className="p-10">
          <EmptyState
            title="Disponível apenas na Assistência Técnica"
            description="Selecione a unidade operacional Assistência Técnica antes de emitir um recibo."
          />
        </Card>
      </>
    );
  }

  const [issuerSnapshot, initialCustomers, initialProducts, duplicatePrefill, sourcePrefill] =
    await Promise.all([
      fetchIssuerSnapshot(profile.organization_id, current.id),
      fetchInitialReceiptCustomers(current.id),
      fetchInitialReceiptProducts(current.id),
      query.duplicate ? buildPrefillFromDuplicate(query.duplicate, current.id) : Promise.resolve(null),
      query.from ? buildPrefillFromSource(query.from, current.id) : Promise.resolve(null),
    ]);

  const prefill = duplicatePrefill ?? sourcePrefill ?? null;

  return (
    <>
      <PageHeader
        title="Novo recibo de venda"
        description="Modo balcão: preencha os 4 blocos com teclado ou chips e visualize a folha A4 ao vivo."
      />
      <ReceiptWorkbench
        businessUnitId={current.id}
        issuerSnapshot={issuerSnapshot}
        initialCustomers={initialCustomers}
        initialProducts={initialProducts}
        prefill={prefill}
        canCreateCustomer={permSet.has("customer.create")}
        canUpdateCustomer={permSet.has("customer.update")}
      />
    </>
  );
}

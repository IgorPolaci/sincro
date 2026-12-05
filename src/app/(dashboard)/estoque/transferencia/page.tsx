import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { TransferForm } from "@/features/inventory/transfer-form";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";

export default async function InventoryTransferPage() {
  await requireAccess("inventory.adjust");
  const [supabase, { current, units }] = await Promise.all([createClient(), getBusinessUnitContext()]);

  const { data } = current
    ? await supabase
      .from("inventory")
      .select("quantity,products!inner(id,name,sku)")
      .eq("business_unit_id", current.id)
      .gt("quantity", 0)
      .order("updated_at", { ascending: false })
    : { data: [] };

  const products = (data ?? []).map((row) => {
    const product = row.products as unknown as { id: string; name: string; sku: string };
    return { ...product, quantity: row.quantity };
  });

  // Strict environment isolation: destinations can only be of the SAME environment type
  const destinations = units.filter((unit) => unit.id !== current?.id && unit.type === current?.type);

  return (
    <>
      <PageHeader
        title="Transferência entre unidades"
        description={`Origem: ${current?.name ?? "não selecionada"}. Transferências entre Assistência Técnica e Loja/Delivery são bloqueadas.`}
      />
      <Card className="max-w-2xl p-6">
        {destinations.length > 0 ? (
          <TransferForm products={products} destinations={destinations} />
        ) : (
          <EmptyState
            title="Transferência indisponível"
            description="Não existem outras unidades do mesmo segmento disponíveis. Transferências entre Assistência Técnica e Loja/Delivery não são permitidas."
          />
        )}
      </Card>
    </>
  );
}

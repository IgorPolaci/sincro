import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { MovementForm } from "@/features/inventory/movement-form";
import { requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";

export default async function MovementPage() {
  await requireAccess(["inventory.entry", "inventory.adjust"]);
  const [supabase, { current }] = await Promise.all([createClient(), getBusinessUnitContext()]);

  if (!current) {
    return (
      <>
        <PageHeader title="Movimentar estoque" description="Selecione uma unidade operacional." />
        <Card className="p-6">
          <EmptyState title="Nenhuma unidade ativa" description="Selecione a loja ou assistência desejada." />
        </Card>
      </>
    );
  }

  const { data } = await supabase
    .from("products")
    .select("id,name,sku")
    .eq("business_unit_id", current.id)
    .is("deleted_at", null)
    .eq("active", true)
    .eq("is_variation_parent", false)
    .order("name");

  return (
    <>
      <PageHeader
        title="Movimentar estoque"
        description={`Toda alteração em ${current.name} gera movimento e auditoria.`}
      />
      <Card className="p-6">
        <MovementForm products={data ?? []} />
      </Card>
    </>
  );
}

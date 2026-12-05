import { PageHeader } from "@/components/shared/page-header";
import { EmptyState } from "@/components/shared/empty-state";
import { Card } from "@/components/ui/card";
import { CustomerImportWizard } from "@/features/imports/customer-import-wizard";
import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Importação de clientes" };

export default async function ImportPage() {
  await requireAccess("settings.manage");
  const [{ current }, supabase] = await Promise.all([
    getBusinessUnitContext(),
    createClient(),
  ]);

  if (!current) {
    return (
      <>
        <PageHeader title="Importação" description="Entrada controlada de clientes por arquivo CSV." />
        <Card className="p-8">
          <EmptyState
            title="Nenhuma unidade selecionada"
            description="Selecione uma unidade operacional antes de iniciar uma importação."
          />
        </Card>
      </>
    );
  }

  const { data: jobs } = await supabase
    .from("import_jobs")
    .select("id,status,total_rows,valid_rows,invalid_rows,created_at")
    .eq("entity", "CUSTOMERS")
    .order("created_at", { ascending: false })
    .limit(10);

  return (
    <>
      <PageHeader
        title="Importação de clientes"
        description="Entrada controlada com pré-validação, gravação transacional em lotes e reexecução idempotente."
      />
      <CustomerImportWizard unitName={current.name} recentJobs={jobs ?? []} />
    </>
  );
}

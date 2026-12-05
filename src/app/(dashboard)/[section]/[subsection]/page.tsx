import { notFound } from "next/navigation";
import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { Card } from "@/components/ui/card";
import { requireAccess } from "@/lib/access";
import { getRequiredPermissionForRoute } from "@/lib/route-access";

const allowed: Record<string, string[]> = { orcamentos: ["novo"], vendas: ["nova"] };

export default async function SubsectionPage({
  params,
}: {
  params: Promise<{ section: string; subsection: string }>;
}) {
  const { section, subsection } = await params;
  if (!allowed[section]?.includes(subsection)) notFound();
  const requirement = getRequiredPermissionForRoute(`/${section}/${subsection}`);
  if (requirement) {
    await requireAccess(requirement);
  }
  const title =
    subsection === "novo" || subsection === "nova"
      ? `Novo ${section === "vendas" ? "pedido" : "orçamento"}`
      : subsection.replaceAll("-", " ");
  return (
    <ModulePlaceholder
      title={title.charAt(0).toUpperCase() + title.slice(1)}
      description="Fluxo preparado para implementação incremental da fase correspondente."
    >
      <Card className="p-8">
        <p className="text-sm text-muted">
          A estrutura de banco, segurança e serviços transacionais deste fluxo já está versionada. A experiência
          avançada de composição será ativada no marco da fase.
        </p>
      </Card>
    </ModulePlaceholder>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ModulePlaceholder } from "@/components/shared/module-placeholder";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { formatCurrency, formatDate } from "@/lib/utils";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasAccess, requireAccess } from "@/lib/access";
import { getRequiredPermissionForRoute } from "@/lib/route-access";

const config: Record<string, { title: string; description: string; table: string; select: string }> = {
  orcamentos: {
    title: "Orçamentos",
    description: "Propostas comerciais e conversões.",
    table: "quotes",
    select: "id,number,status,total,created_at",
  },
  vendas: {
    title: "Vendas",
    description: "Pedidos concluídos e cancelamentos.",
    table: "sales",
    select: "id,number,status,total,created_at",
  },
  fornecedores: {
    title: "Fornecedores",
    description: "Parceiros e contatos de abastecimento.",
    table: "suppliers",
    select: "id,name,document,phone,active",
  },
  auditoria: {
    title: "Auditoria",
    description: "Histórico imutável das ações relevantes.",
    table: "audit_logs",
    select: "id,action,entity,created_at",
  },
  usuarios: {
    title: "Usuários",
    description: "Acessos, papéis e permissões.",
    table: "profiles",
    select: "id,name,email,active,created_at",
  },
};

export default async function GenericSection({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (section === "relatorios") {
    await requireAccess("report.view");
    return (
      <ModulePlaceholder title="Relatórios" description="Indicadores consolidados por período">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            "Vendas por período",
            "Produtos mais vendidos",
            "Acessórios vendidos no balcão",
            "Clientes que mais compraram",
            "Produtos abaixo do mínimo",
          ].map((x) => (
            <Card key={x} className="p-5">
              <h2 className="font-semibold">{x}</h2>
              <p className="mt-2 text-sm text-muted">
                Filtros de hoje, 7 dias, 30 dias, mês e período personalizado.
              </p>
            </Card>
          ))}
        </div>
      </ModulePlaceholder>
    );
  }
  if (section === "configuracoes") {
    await requireAccess("settings.manage");
    const canManageCatalog = await hasAccess("service_catalog.manage");
    const settingsCards: Array<[string, string, string]> = [
      ["Usuários e permissões", "/configuracoes/usuarios", "Abrir configuração"],
      ...(canManageCatalog
        ? ([
            [
              "Serviços e valores",
              "/configuracoes/servicos",
              "Catálogo de serviços pré-definidos para O.S.",
            ],
          ] as Array<[string, string, string]>)
        : []),
      ["Lixeira", "/configuracoes/lixeira", "Abrir configuração"],
      ["Importação", "/configuracoes/importacao", "Abrir configuração"],
      ["Backups", "/configuracoes/backups", "Abrir configuração"],
    ];
    return (
      <ModulePlaceholder title="Configurações" description="Administração, catálogo técnico, importação, lixeira e backups">
        <div className="grid gap-4 md:grid-cols-3">
          {settingsCards.map(([x, href, desc]) => (
            <Link href={href} key={x}>
              <Card className="p-5 transition hover:border-primary">
                <h2 className="font-semibold">{x}</h2>
                <p className="mt-2 text-sm text-muted">{desc}</p>
              </Card>
            </Link>
          ))}
        </div>
      </ModulePlaceholder>
    );
  }
  const c = config[section];
  if (!c) notFound();
  const requirement = getRequiredPermissionForRoute(`/${section}`);
  if (requirement) {
    await requireAccess(requirement);
  }
  const [supabase, { current }] = await Promise.all([createClient(), getBusinessUnitContext()]);
  let query = supabase
    .from(c.table)
    .select(c.select)
    .order(section === "fornecedores" ? "name" : "created_at", { ascending: false })
    .limit(25);
  if (["orcamentos", "vendas"].includes(section) && current) query = query.eq("business_unit_id", current.id);
  const { data } = await query;
  const rows = (data ?? []) as unknown as Record<string, unknown>[];
  return (
    <ModulePlaceholder
      title={c.title}
      description={`${c.description}${["orcamentos", "vendas"].includes(section) && current ? ` Unidade: ${current.name}.` : ""}`}
    >
      <Card>
        {rows.length ? (
          <div className="divide-y">
            {rows.map((row, i) => (
              <div key={String(row.id ?? i)} className="flex items-center justify-between gap-5 px-5 py-4 text-sm">
                <div>
                  <p className="font-semibold">
                    {String(row.name ?? row.description ?? row.number ?? row.action ?? "Registro")}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {String(row.entity ?? row.document ?? row.email ?? row.status ?? "")}
                  </p>
                </div>
                <div className="text-right">
                  <p>
                    {row.total !== undefined
                      ? formatCurrency(row.total as string)
                      : row.amount !== undefined
                        ? formatCurrency(row.amount as string)
                        : ""}
                  </p>
                  <p className="text-xs text-muted">{formatDate(String(row.created_at ?? row.due_date ?? ""))}</p>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState />
        )}
      </Card>
    </ModulePlaceholder>
  );
}

import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { RestoreTrashButton } from "@/features/trash/restore-button";
import { requireAccess } from "@/lib/access";
import { formatDate } from "@/lib/utils";

type TrashRow = {
  id: string;
  name: string;
  deleted_at: string | null;
  entity: "customers" | "products" | "suppliers" | "product_categories" | "delivery_zones" | "coupons";
  label: string;
  hint?: string;
};

export default async function TrashPage() {
  await requireAccess("settings.manage");
  const supabase = await createClient();
  const [customers, products, suppliers, categories, zones, coupons] = await Promise.all([
    supabase.from("customers").select("id,name,deleted_at").not("deleted_at", "is", null),
    supabase.from("products").select("id,name,deleted_at,parent_product_id").not("deleted_at", "is", null),
    supabase.from("suppliers").select("id,name,deleted_at").not("deleted_at", "is", null),
    supabase.from("product_categories").select("id,name,deleted_at").not("deleted_at", "is", null),
    supabase.from("delivery_zones").select("id,name,neighborhood,deleted_at").not("deleted_at", "is", null),
    supabase.from("coupons").select("id,code,deleted_at").not("deleted_at", "is", null),
  ]);

  const rows: TrashRow[] = [
    ...(customers.data ?? []).map((x) => ({
      id: x.id,
      name: x.name,
      deleted_at: x.deleted_at,
      entity: "customers" as const,
      label: "Cliente",
    })),
    ...(products.data ?? [])
      .filter((x) => !x.parent_product_id)
      .map((x) => ({
        id: x.id,
        name: x.name,
        deleted_at: x.deleted_at,
        entity: "products" as const,
        label: "Produto",
        hint: "Ao restaurar, permanece despublicado e com estoque zero (exige nova entrada explícita).",
      })),
    ...(suppliers.data ?? []).map((x) => ({
      id: x.id,
      name: x.name,
      deleted_at: x.deleted_at,
      entity: "suppliers" as const,
      label: "Fornecedor",
    })),
    ...(categories.data ?? []).map((x) => ({
      id: x.id,
      name: x.name,
      deleted_at: x.deleted_at,
      entity: "product_categories" as const,
      label: "Categoria",
    })),
    ...(zones.data ?? []).map((x) => ({
      id: x.id,
      name: `${x.name} (${x.neighborhood})`,
      deleted_at: x.deleted_at,
      entity: "delivery_zones" as const,
      label: "Área de entrega",
    })),
    ...(coupons.data ?? []).map((x) => ({
      id: x.id,
      name: x.code,
      deleted_at: x.deleted_at,
      entity: "coupons" as const,
      label: "Cupom",
    })),
  ];

  return (
    <>
      <PageHeader
        title="Lixeira"
        description="Restaure registros removidos com auditoria. Produtos restaurados permanecem despublicados e sem reposição automática de estoque."
      />
      <Card>
        {rows.length ? (
          <div className="divide-y">
            {rows.map((row) => (
              <div key={`${row.entity}-${row.id}`} className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                <div>
                  <p className="font-semibold">{row.name}</p>
                  <p className="text-muted text-xs">
                    {row.label} · removido em {row.deleted_at ? formatDate(row.deleted_at) : "—"}
                  </p>
                  {row.hint && <p className="text-muted mt-0.5 text-[11px]">{row.hint}</p>}
                </div>
                <RestoreTrashButton entity={row.entity} id={row.id} />
              </div>
            ))}
          </div>
        ) : (
          <EmptyState title="A lixeira está vazia" description="Registros removidos com segurança aparecerão aqui." />
        )}
      </Card>
    </>
  );
}

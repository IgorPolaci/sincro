import Link from "next/link";
import { ArrowLeftRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/empty-state";
import { getBusinessUnitContext } from "@/lib/business-units";
import { getMyPermissionSet, requireAccess } from "@/lib/access";
import { SearchBar } from "@/components/shared/search-bar";
import { hasPermissionRequirement } from "@/lib/route-access";

export default async function InventoryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAccess("inventory.view");
  const [{ q = "" }, { current }, supabase, permSet] = await Promise.all([
    searchParams,
    getBusinessUnitContext(),
    createClient(),
    getMyPermissionSet(),
  ]);
  const canTransfer = hasPermissionRequirement(permSet, "inventory.adjust");
  const canMove = hasPermissionRequirement(permSet, ["inventory.entry", "inventory.adjust"]);
  const query = supabase
    .from("inventory")
    .select("id,quantity,updated_at,products!inner(id,name,sku,minimum_stock,unit,location,is_variation_parent,deleted_at)")
    .eq("products.is_variation_parent", false)
    .is("products.deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(100);
  let scopedQuery = current ? query.eq("business_unit_id", current.id) : null;
  if (scopedQuery && q) {
    const term = q.replace(/[,%()]/g, "");
    scopedQuery = scopedQuery.or(`name.ilike.%${term}%,sku.ilike.%${term}%`, { referencedTable: "products" });
  }
  const { data } = scopedQuery ? await scopedQuery : { data: [] };
  const action =
    canTransfer || canMove ? (
      <div className="flex gap-2">
        {canTransfer && (
          <Link
            href="/estoque/transferencia"
            className="inline-flex h-10 items-center gap-2 rounded-lg border bg-white px-4 text-sm font-semibold"
          >
            <ArrowLeftRight className="h-4 w-4" />
            Transferir
          </Link>
        )}
        {canMove && (
          <Link
            href="/estoque/movimentacao"
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-white"
          >
            <ArrowLeftRight className="h-4 w-4" />
            Movimentar
          </Link>
        )}
      </div>
    ) : undefined;
  return (
    <>
      <PageHeader
        title="Estoque"
        description={`Saldo exclusivo de ${current?.name ?? "unidade não selecionada"}.`}
        action={action}
      />
      <Card>
        <div className="p-4">
          <SearchBar placeholder="Buscar variação, nome ou SKU no estoque" defaultValue={q} />
        </div>
        {data?.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-slate-50 text-left text-xs uppercase text-muted">
                <tr>
                  {["Produto", "SKU", "Atual", "Mínimo", "Situação", "Localização"].map((h) => (
                    <th key={h} className="px-5 py-3">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {data.map((row) => {
                  const p = row.products as unknown as {
                    name: string;
                    sku: string;
                    minimum_stock: number;
                    unit: string;
                    location: string | null;
                  };
                  const qty = Number(row.quantity);
                  const min = Number(p.minimum_stock);
                  const status =
                    qty <= 0
                      ? (["SEM ESTOQUE", "danger"] as const)
                      : qty <= min
                        ? (["BAIXO", "warning"] as const)
                        : (["NORMAL", "success"] as const);
                  return (
                    <tr key={row.id}>
                      <td className="px-5 py-4 font-semibold">{p.name}</td>
                      <td className="px-5 py-4">{p.sku}</td>
                      <td className="px-5 py-4">
                        {qty} {p.unit}
                      </td>
                      <td className="px-5 py-4">{min}</td>
                      <td className="px-5 py-4">
                        <Badge tone={status[1]}>{status[0]}</Badge>
                      </td>
                      <td className="px-5 py-4">{p.location || "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState
            title="Estoque ainda não inicializado"
            description={`Faça uma entrada para ${current?.name ?? "a unidade selecionada"}.`}
          />
        )}
      </Card>
    </>
  );
}

import Link from "next/link";
import { Plus } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";
import { PageHeader } from "@/components/shared/page-header";
import { SearchBar } from "@/components/shared/search-bar";
import { Pagination } from "@/components/shared/pagination";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { CustomerTable } from "@/features/customers/customer-table";

export const metadata = { title: "Clientes" };

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  await requireAccess("customer.view");
  const [{ q = "", page = "1" }, supabase, { current }] = await Promise.all([
    searchParams,
    createClient(),
    getBusinessUnitContext(),
  ]);

  if (!current) {
    return (
      <>
        <PageHeader title="Clientes" description="Cadastros, contatos e histórico comercial do ambiente." />
        <Card className="p-10">
          <EmptyState title="Nenhum ambiente selecionado" description="Selecione uma unidade operacional para gerenciar clientes." />
        </Card>
      </>
    );
  }

  const currentPage = Math.max(1, Number(page) || 1);
  let query = supabase
    .from("customers")
    .select("id,name,document,phone,email,active,customer_addresses(city,state,is_primary)", { count: "exact" })
    .eq("business_unit_id", current.id)
    .is("deleted_at", null)
    .order("name")
    .range((currentPage - 1) * 25, currentPage * 25 - 1);

  if (q) {
    const term = q.replace(/[,%()]/g, "");
    query = query.or(`name.ilike.%${term}%,document.ilike.%${term}%,phone.ilike.%${term}%`);
  }

  const { data, count } = await query;
  const rows = ((data ?? []) as Array<{
    id: string;
    name: string;
    document: string | null;
    phone: string | null;
    email: string | null;
    active: boolean;
    customer_addresses?: Array<{ city: string | null; state: string | null; is_primary: boolean }> | null;
  }>).map((row) => {
    const addresses = row.customer_addresses ?? [];
    const primary = addresses.find((a) => a.is_primary) ?? addresses[0];
    const location = primary ? [primary.city, primary.state].filter(Boolean).join(" / ") || null : null;
    return {
      id: row.id,
      name: row.name,
      document: row.document,
      phone: row.phone,
      email: row.email,
      active: row.active,
      location,
    };
  });

  return (
    <>
      <PageHeader
        title="Clientes"
        description={`Cadastros, contatos e histórico de ${current.name}.`}
        action={
          <Link
            href="/clientes/novo"
            className="bg-primary inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            Novo cliente
          </Link>
        }
      />
      <Card>
        <div className="p-4">
          <SearchBar placeholder="Nome, documento ou telefone" defaultValue={q} />
        </div>
        <CustomerTable data={rows} />
        <Pagination page={currentPage} total={count ?? 0} q={q} />
      </Card>
    </>
  );
}

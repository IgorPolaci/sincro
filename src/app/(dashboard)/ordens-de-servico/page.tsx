import Link from "next/link";
import { Plus } from "lucide-react";
import { z } from "zod";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { SearchBar } from "@/components/shared/search-bar";
import { createClient } from "@/lib/supabase/server";
import { getBusinessUnitContext } from "@/lib/business-units";
import {
  ServiceOrdersKanban,
  type KanbanOrder,
  type KanbanStatus,
} from "@/features/service-orders/service-orders-kanban";

export const metadata = { title: "Ordens de serviço — Quadro Kanban" };

export default async function ServiceOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const [{ q: rawQuery = "", status: rawStatus }, supabase, { current }] = await Promise.all([
    searchParams,
    createClient(),
    getBusinessUnitContext(),
  ]);

  if (current?.type !== "TECHNICAL_ASSISTANCE")
    return (
      <>
        <PageHeader title="Ordens de serviço" description="Operação exclusiva da Assistência Técnica." />
        <Card className="p-10">
          <EmptyState
            title="Selecione Assistência Técnica"
            description="Use o seletor no topo para acessar as ordens de serviço e o estoque de peças deste segmento."
          />
        </Card>
      </>
    );

  const q = z.string().trim().max(80).catch("").parse(rawQuery);
  const activeStatusFilter = rawStatus?.trim() || undefined;

  // 1. Fetch statuses for this assistance unit in operational order
  const { data: statusesData } = await supabase
    .from("service_order_statuses")
    .select("id,code,name,color,position,is_final")
    .eq("business_unit_id", current.id)
    .eq("active", true)
    .order("position", { ascending: true });

  const statuses: KanbanStatus[] = (statusesData ?? []).map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    color: s.color,
    position: s.position,
    is_final: s.is_final,
  }));

  // 2. Fetch service orders for the active unit
  let query = supabase
    .from("service_orders")
    .select(
      "id,number,equipment_name,imei,total,created_at,status_id,customers(name,document),service_order_statuses!inner(id,code,name,color)",
    )
    .eq("business_unit_id", current.id)
    .order("created_at", { ascending: false })
    .limit(200);

  if (q) {
    const term = q.replace(/[,%()]/g, "");
    const { data: matchingCustomers } = await supabase
      .from("customers")
      .select("id")
      .eq("business_unit_id", current.id)
      .or(`name.ilike.%${term}%,document.ilike.%${term}%`)
      .is("deleted_at", null)
      .limit(100);

    const customerFilter = matchingCustomers?.length
      ? `,customer_id.in.(${matchingCustomers.map((customer) => customer.id).join(",")})`
      : "";
    query = query.or(`number.ilike.%${term}%,equipment_name.ilike.%${term}%,imei.ilike.%${term}%${customerFilter}`);
  }

  const { data: ordersData } = await query;

  // 3. Fetch status history to determine when each order entered its current status
  const orderIds = (ordersData ?? []).map((o) => o.id);
  const statusEnteredMap = new Map<string, string>();

  if (orderIds.length > 0) {
    const { data: historyData } = await supabase
      .from("service_order_status_history")
      .select("service_order_id,to_status_id,created_at")
      .in("service_order_id", orderIds)
      .order("created_at", { ascending: false });

    for (const h of historyData ?? []) {
      if (!statusEnteredMap.has(h.service_order_id)) {
        statusEnteredMap.set(h.service_order_id, h.created_at);
      }
    }
  }

  const kanbanOrders: KanbanOrder[] = (ordersData ?? []).map((row) => {
    const statusObj = row.service_order_statuses as unknown as { id: string; code: string; name: string; color: string };
    const cust = row.customers as unknown as { name: string; document: string | null } | null;
    const enteredAt = statusEnteredMap.get(row.id) ?? row.created_at;

    return {
      id: row.id,
      number: row.number,
      equipment_name: row.equipment_name,
      imei: row.imei,
      total: row.total,
      created_at: row.created_at,
      status_id: statusObj?.id ?? row.status_id,
      status_code: statusObj?.code ?? "ORCAMENTO_PENDENTE",
      status_entered_at: enteredAt,
      customer_name: cust?.name ?? "Sem cliente vinculado",
      customer_document: cust?.document ?? null,
    };
  });

  return (
    <>
      <PageHeader
        title="Ordens de serviço"
        description="Quadro operacional Kanban: acompanhe diagnósticos, orçamentos, faturamento e retirada."
        action={
          <Link
            href="/ordens-de-servico/nova"
            className="bg-primary inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            Nova O.S.
          </Link>
        }
      />
      <div className="space-y-4">
        <Card className="p-4">
          <SearchBar placeholder="Buscar por número da O.S., IMEI, cliente ou CPF" defaultValue={q} />
        </Card>
        <ServiceOrdersKanban
          statuses={statuses}
          initialOrders={kanbanOrders}
          activeStatusFilter={activeStatusFilter}
        />
      </div>
    </>
  );
}

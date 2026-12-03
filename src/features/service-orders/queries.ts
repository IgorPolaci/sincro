import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  KANBAN_COLUMN_PAGE_SIZE,
  LIST_PAGE_SIZE,
  type KanbanOrder,
  type KanbanStatus,
} from "./board-utils";

type TypedSupabase = SupabaseClient<Database>;

const SERVICE_ORDER_SELECT =
  "id,number,equipment_name,imei,total,created_at,status_id,assigned_technician_id,customers(name,document),service_order_statuses!inner(id,code,name,color),profiles!service_orders_assigned_technician_id_fkey(name)";

type RawOrderRow = {
  id: string;
  number: string;
  equipment_name: string;
  imei: string | null;
  total: number;
  created_at: string;
  status_id: string;
  assigned_technician_id: string | null;
  customers: { name: string; document: string | null } | null;
  service_order_statuses: { id: string; code: string; name: string; color: string } | null;
  profiles: { name: string } | null;
};

export async function fetchServiceOrderStatuses(
  supabase: TypedSupabase,
  businessUnitId: string,
): Promise<{ activeStatuses: KanbanStatus[]; hiddenStatuses: KanbanStatus[] }> {
  const { data } = await supabase
    .from("service_order_statuses")
    .select("id,code,name,color,position,is_final,active")
    .eq("business_unit_id", businessUnitId)
    .order("position", { ascending: true })
    .order("created_at", { ascending: true });

  const all: KanbanStatus[] = (data ?? []).map((s) => ({
    id: s.id,
    code: s.code,
    name: s.name,
    color: s.color,
    position: s.position,
    is_final: s.is_final,
    active: s.active,
  }));

  return {
    activeStatuses: all.filter((s) => s.active !== false),
    hiddenStatuses: all.filter((s) => s.active === false),
  };
}

export async function buildOrderSearchFilter(
  supabase: TypedSupabase,
  rawQuery: string,
): Promise<string | null> {
  const term = rawQuery.trim().replace(/[,%()]/g, "");
  if (!term) return null;

  const { data: matchingCustomers } = await supabase
    .from("customers")
    .select("id")
    .or(`name.ilike.%${term}%,document.ilike.%${term}%`)
    .is("deleted_at", null)
    .limit(100);

  const customerFilter = matchingCustomers?.length
    ? `,customer_id.in.(${matchingCustomers.map((customer) => customer.id).join(",")})`
    : "";

  return `number.ilike.%${term}%,equipment_name.ilike.%${term}%,imei.ilike.%${term}%${customerFilter}`;
}

export async function enrichOrdersWithHistory(
  supabase: TypedSupabase,
  rows: ReadonlyArray<RawOrderRow>,
): Promise<KanbanOrder[]> {
  if (rows.length === 0) return [];

  const orderIds = rows.map((row) => row.id);
  const statusEnteredMap = new Map<string, string>();

  const { data: historyData } = await supabase
    .from("service_order_status_history")
    .select("service_order_id,to_status_id,changed_at")
    .in("service_order_id", orderIds)
    .order("changed_at", { ascending: false });

  if (historyData) {
    const orderStatusLookup = new Map<string, string>();
    for (const row of rows) {
      orderStatusLookup.set(row.id, row.status_id);
    }

    for (const entry of historyData) {
      if (
        !statusEnteredMap.has(entry.service_order_id) &&
        entry.to_status_id === orderStatusLookup.get(entry.service_order_id)
      ) {
        statusEnteredMap.set(entry.service_order_id, entry.changed_at);
      }
    }
  }

  return rows.map((row) => ({
    id: row.id,
    number: row.number,
    equipment_name: row.equipment_name,
    imei: row.imei,
    total: row.total,
    created_at: row.created_at,
    status_id: row.status_id,
    status_code: row.service_order_statuses?.code ?? "ORCAMENTO_PENDENTE",
    status_entered_at: statusEnteredMap.get(row.id) ?? row.created_at,
    customer_name: row.customers?.name ?? "Cliente não identificado",
    customer_document: row.customers?.document ?? null,
    assigned_technician_id: row.assigned_technician_id,
    assigned_technician_name: row.profiles?.name ?? null,
  }));
}

export async function fetchKanbanInitialData(
  supabase: TypedSupabase,
  businessUnitId: string,
  activeStatuses: ReadonlyArray<KanbanStatus>,
  q: string,
): Promise<{
  orders: KanbanOrder[];
  totalByStatus: Record<string, number>;
}> {
  if (activeStatuses.length === 0) {
    return { orders: [], totalByStatus: {} };
  }

  const orFilter = await buildOrderSearchFilter(supabase, q);

  const columnResults = await Promise.all(
    activeStatuses.map(async (status) => {
      let query = supabase
        .from("service_orders")
        .select(SERVICE_ORDER_SELECT, { count: "exact" })
        .eq("business_unit_id", businessUnitId)
        .eq("status_id", status.id)
        .order("created_at", { ascending: false })
        .range(0, KANBAN_COLUMN_PAGE_SIZE - 1);

      if (orFilter) {
        query = query.or(orFilter);
      }

      const { data, count } = await query;
      return {
        code: status.code,
        rows: (data ?? []) as unknown as RawOrderRow[],
        count: count ?? 0,
      };
    }),
  );

  const totalByStatus: Record<string, number> = {};
  const combinedRows: RawOrderRow[] = [];

  for (const result of columnResults) {
    totalByStatus[result.code] = result.count;
    combinedRows.push(...result.rows);
  }

  const orders = await enrichOrdersWithHistory(supabase, combinedRows);
  return { orders, totalByStatus };
}

export async function fetchColumnMoreOrders(
  supabase: TypedSupabase,
  businessUnitId: string,
  statusId: string,
  offset: number,
  q: string,
  limit = KANBAN_COLUMN_PAGE_SIZE,
): Promise<{ orders: KanbanOrder[]; total: number; hasMore: boolean }> {
  const orFilter = await buildOrderSearchFilter(supabase, q);

  let query = supabase
    .from("service_orders")
    .select(SERVICE_ORDER_SELECT, { count: "exact" })
    .eq("business_unit_id", businessUnitId)
    .eq("status_id", statusId)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (orFilter) {
    query = query.or(orFilter);
  }

  const { data, count, error } = await query;
  if (error) {
    throw error;
  }

  const rawRows = (data ?? []) as unknown as RawOrderRow[];
  const orders = await enrichOrdersWithHistory(supabase, rawRows);
  const total = count ?? orders.length;

  return {
    orders,
    total,
    hasMore: offset + orders.length < total,
  };
}

export async function fetchServiceOrdersListPage(
  supabase: TypedSupabase,
  businessUnitId: string,
  params: {
    page: number;
    pageSize?: number;
    q: string;
    statusCode?: string;
  },
): Promise<{ orders: KanbanOrder[]; total: number; page: number }> {
  const pageSize = params.pageSize ?? LIST_PAGE_SIZE;
  const page = Math.max(1, params.page);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const orFilter = await buildOrderSearchFilter(supabase, params.q);

  let query = supabase
    .from("service_orders")
    .select(SERVICE_ORDER_SELECT, { count: "exact" })
    .eq("business_unit_id", businessUnitId)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (params.statusCode) {
    query = query.eq("service_order_statuses.code", params.statusCode);
  }

  if (orFilter) {
    query = query.or(orFilter);
  }

  const { data, count } = await query;
  const rawRows = (data ?? []) as unknown as RawOrderRow[];
  const orders = await enrichOrdersWithHistory(supabase, rawRows);

  return {
    orders,
    total: count ?? 0,
    page,
  };
}

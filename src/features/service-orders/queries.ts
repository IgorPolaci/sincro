import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  KANBAN_COLUMN_PAGE_SIZE,
  LIST_PAGE_SIZE,
  type KanbanOrder,
  type KanbanStatus,
} from "./board-utils";
import {
  QUOTE_PENDING_STATUS_CODES,
  QUOTE_STALE_HOURS,
  READY_STATUS_CODES,
  STALE_PICKUP_DAYS,
  WARRANTY_STATUS_CODES,
  isOpenStatus,
  matchesFunnelGroup,
  type BoardQuickFilter,
  type FunnelGroupId,
} from "./dashboard-config";
import {
  classifyPickup,
  daysBetween,
  endOfDaySP,
  hoursBetween,
  isDueToday,
  startOfDaySP,
} from "./dashboard-utils";

type TypedSupabase = SupabaseClient<Database>;

export type BoardFilterParams = {
  grupo?: FunnelGroupId;
  filtro?: BoardQuickFilter;
  tecnico?: string;
};

const SERVICE_ORDER_SELECT =
  "id,number,equipment_name,imei,total,created_at,estimated_delivery_at,pickup_scheduled_at,is_warranty,status_id,assigned_technician_id,customers(name,document),service_order_statuses!inner(id,code,name,color),profiles!service_orders_assigned_technician_id_fkey(name)";

type RawOrderRow = {
  id: string;
  number: string;
  equipment_name: string;
  imei: string | null;
  total: number;
  created_at: string;
  estimated_delivery_at: string | null;
  pickup_scheduled_at: string | null;
  is_warranty: boolean;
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
    estimated_delivery_at: row.estimated_delivery_at,
    pickup_scheduled_at: row.pickup_scheduled_at,
    is_warranty: row.is_warranty,
  }));
}

type ResolvedBoardConstraint = {
  empty: boolean;
  allowedStatusIds: string[] | null;
  orderIdsIn: string[] | null;
  dueBeforeIso?: string;
  dueFromIso?: string;
  dueToIso?: string;
  dueIsNull?: boolean;
  tecnico?: string;
};

function intersectIds(current: string[] | null, next: string[]): string[] {
  if (current === null) return next;
  const nextSet = new Set(next);
  return current.filter((id) => nextSet.has(id));
}

function applyTechFilter<T extends { eq: (col: string, val: string) => T; is: (col: string, val: null) => T }>(
  query: T,
  tecnico?: string,
): T {
  if (!tecnico) return query;
  return tecnico === "none"
    ? query.is("assigned_technician_id", null)
    : query.eq("assigned_technician_id", tecnico);
}

async function resolveBoardFilterConstraint(
  supabase: TypedSupabase,
  businessUnitId: string,
  statusesInput: ReadonlyArray<KanbanStatus> | undefined,
  filters: BoardFilterParams & { statusCode?: string },
): Promise<ResolvedBoardConstraint> {
  const { statusCode, grupo, filtro, tecnico } = filters;

  if (!statusCode && !grupo && !filtro && !tecnico) {
    return { empty: false, allowedStatusIds: null, orderIdsIn: null };
  }

  const statuses =
    statusesInput ?? (await fetchServiceOrderStatuses(supabase, businessUnitId)).activeStatuses;

  let allowedStatusIds: string[] | null = null;

  if (statusCode) {
    allowedStatusIds = intersectIds(
      allowedStatusIds,
      statuses.filter((s) => s.code === statusCode).map((s) => s.id),
    );
  }

  if (grupo) {
    allowedStatusIds = intersectIds(
      allowedStatusIds,
      statuses.filter((s) => matchesFunnelGroup(s.code, grupo)).map((s) => s.id),
    );
  }

  if (filtro === "late" || filtro === "due_today" || filtro === "no_deadline" || filtro === "pickup_today") {
    allowedStatusIds = intersectIds(
      allowedStatusIds,
      statuses.filter((s) => isOpenStatus(s.code)).map((s) => s.id),
    );
  } else if (filtro === "stale_pickup") {
    const readyCodes = new Set<string>(READY_STATUS_CODES);
    allowedStatusIds = intersectIds(
      allowedStatusIds,
      statuses.filter((s) => readyCodes.has(s.code)).map((s) => s.id),
    );
  } else if (filtro === "quote_pending") {
    const quoteCodes = new Set<string>(QUOTE_PENDING_STATUS_CODES);
    allowedStatusIds = intersectIds(
      allowedStatusIds,
      statuses.filter((s) => quoteCodes.has(s.code)).map((s) => s.id),
    );
  }

  if (allowedStatusIds !== null && allowedStatusIds.length === 0) {
    return { empty: true, allowedStatusIds: [], orderIdsIn: null, tecnico };
  }

  const now = new Date();

  if (filtro === "late") {
    return {
      empty: false,
      allowedStatusIds,
      orderIdsIn: null,
      dueBeforeIso: now.toISOString(),
      tecnico,
    };
  }

  if (filtro === "due_today") {
    return {
      empty: false,
      allowedStatusIds,
      orderIdsIn: null,
      dueFromIso: startOfDaySP(now).toISOString(),
      dueToIso: endOfDaySP(now).toISOString(),
      tecnico,
    };
  }

  if (filtro === "no_deadline") {
    return {
      empty: false,
      allowedStatusIds,
      orderIdsIn: null,
      dueIsNull: true,
      tecnico,
    };
  }

  if (filtro === "warranty") {
    const warrantyCodes = new Set<string>(WARRANTY_STATUS_CODES);
    const warrantyStatusIds = statuses
      .filter((s) => warrantyCodes.has(s.code))
      .map((s) => s.id);

    let wQuery = supabase
      .from("service_orders")
      .select("id")
      .eq("business_unit_id", businessUnitId);

    if (allowedStatusIds && allowedStatusIds.length > 0) {
      wQuery = wQuery.in("status_id", allowedStatusIds);
    }
    if (tecnico) {
      wQuery = applyTechFilter(wQuery, tecnico);
    }
    if (warrantyStatusIds.length > 0) {
      wQuery = wQuery.or(`is_warranty.eq.true,status_id.in.(${warrantyStatusIds.join(",")})`);
    } else {
      wQuery = wQuery.eq("is_warranty", true);
    }

    const { data: warrantyRows } = await wQuery;
    const ids = (warrantyRows ?? []).map((r) => r.id);
    if (ids.length === 0) {
      return { empty: true, allowedStatusIds, orderIdsIn: [], tecnico };
    }
    return { empty: false, allowedStatusIds, orderIdsIn: ids, tecnico };
  }

  if (filtro === "stale_pickup" || filtro === "quote_pending" || filtro === "pickup_today") {
    if (!allowedStatusIds || allowedStatusIds.length === 0) {
      return { empty: true, allowedStatusIds: [], orderIdsIn: [], tecnico };
    }

    let cQuery = supabase
      .from("service_orders")
      .select("id,status_id,created_at,estimated_delivery_at,pickup_scheduled_at")
      .eq("business_unit_id", businessUnitId)
      .in("status_id", allowedStatusIds);

    if (tecnico) {
      cQuery = applyTechFilter(cQuery, tecnico);
    }

    const { data: candidates } = await cQuery;
    if (!candidates || candidates.length === 0) {
      return { empty: true, allowedStatusIds, orderIdsIn: [], tecnico };
    }

    const candidateIds = candidates.map((c) => c.id);
    const { data: historyRows } = await supabase
      .from("service_order_status_history")
      .select("service_order_id,to_status_id,changed_at")
      .in("service_order_id", candidateIds)
      .in("to_status_id", allowedStatusIds)
      .order("changed_at", { ascending: filtro === "pickup_today" });

    const enteredMap = new Map<string, string>();
    for (const row of historyRows ?? []) {
      if (!enteredMap.has(row.service_order_id)) {
        enteredMap.set(row.service_order_id, row.changed_at);
      }
    }

    const statusCodeById = new Map(statuses.map((s) => [s.id, s.code]));
    const readyCodes = new Set<string>(READY_STATUS_CODES);
    const todayStart = startOfDaySP(now).getTime();
    const todayEnd = endOfDaySP(now).getTime();

    const matchedIds = candidates
      .filter((order) => {
        const refDate = enteredMap.get(order.id) ?? order.created_at;
        if (filtro === "stale_pickup") {
          return daysBetween(refDate, now) >= STALE_PICKUP_DAYS[0];
        }
        if (filtro === "quote_pending") {
          return hoursBetween(refDate, now) >= QUOTE_STALE_HOURS;
        }
        const statusCodeForOrder = statusCodeById.get(order.status_id);
        const pickupState = classifyPickup(
          {
            pickup_scheduled_at: order.pickup_scheduled_at,
            status_code: statusCodeForOrder,
          },
          now,
        );
        if (pickupState === "today" || pickupState === "overdue") {
          return true;
        }
        if (statusCodeForOrder && readyCodes.has(statusCodeForOrder)) {
          if (isDueToday(order.estimated_delivery_at, statusCodeForOrder, now)) {
            return true;
          }
          const readyTime = new Date(refDate).getTime();
          return !Number.isNaN(readyTime) && readyTime >= todayStart && readyTime <= todayEnd;
        }
        return false;
      })
      .map((order) => order.id);

    if (matchedIds.length === 0) {
      return { empty: true, allowedStatusIds, orderIdsIn: [], tecnico };
    }

    return { empty: false, allowedStatusIds, orderIdsIn: matchedIds, tecnico };
  }

  return { empty: false, allowedStatusIds, orderIdsIn: null, tecnico };
}

export async function fetchKanbanInitialData(
  supabase: TypedSupabase,
  businessUnitId: string,
  activeStatuses: ReadonlyArray<KanbanStatus>,
  q: string,
  filters: BoardFilterParams = {},
): Promise<{
  orders: KanbanOrder[];
  totalByStatus: Record<string, number>;
}> {
  if (activeStatuses.length === 0) {
    return { orders: [], totalByStatus: {} };
  }

  const [orFilter, constraint] = await Promise.all([
    buildOrderSearchFilter(supabase, q),
    resolveBoardFilterConstraint(supabase, businessUnitId, activeStatuses, filters),
  ]);

  if (constraint.empty) {
    const emptyTotals: Record<string, number> = {};
    for (const status of activeStatuses) {
      emptyTotals[status.code] = 0;
    }
    return { orders: [], totalByStatus: emptyTotals };
  }

  const allowedSet = constraint.allowedStatusIds
    ? new Set(constraint.allowedStatusIds)
    : null;

  const columnResults = await Promise.all(
    activeStatuses.map(async (status) => {
      if (allowedSet && !allowedSet.has(status.id)) {
        return { code: status.code, rows: [] as RawOrderRow[], count: 0 };
      }

      let query = supabase
        .from("service_orders")
        .select(SERVICE_ORDER_SELECT, { count: "exact" })
        .eq("business_unit_id", businessUnitId)
        .eq("status_id", status.id)
        .order("created_at", { ascending: false })
        .range(0, KANBAN_COLUMN_PAGE_SIZE - 1);

      if (constraint.tecnico) {
        query = applyTechFilter(query, constraint.tecnico);
      }
      if (constraint.orderIdsIn) {
        query = query.in("id", constraint.orderIdsIn);
      }
      if (constraint.dueBeforeIso) {
        query = query
          .not("estimated_delivery_at", "is", null)
          .lt("estimated_delivery_at", constraint.dueBeforeIso);
      }
      if (constraint.dueFromIso && constraint.dueToIso) {
        query = query
          .gte("estimated_delivery_at", constraint.dueFromIso)
          .lte("estimated_delivery_at", constraint.dueToIso);
      }
      if (constraint.dueIsNull) {
        query = query.is("estimated_delivery_at", null);
      }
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
  filters: Omit<BoardFilterParams, "grupo"> & { statusCode?: string } = {},
): Promise<{ orders: KanbanOrder[]; total: number; hasMore: boolean }> {
  const [orFilter, constraint] = await Promise.all([
    buildOrderSearchFilter(supabase, q),
    resolveBoardFilterConstraint(supabase, businessUnitId, undefined, {
      statusCode: filters.statusCode,
      filtro: filters.filtro,
      tecnico: filters.tecnico,
    }),
  ]);

  if (
    constraint.empty ||
    (constraint.allowedStatusIds && !constraint.allowedStatusIds.includes(statusId))
  ) {
    return { orders: [], total: 0, hasMore: false };
  }

  let query = supabase
    .from("service_orders")
    .select(SERVICE_ORDER_SELECT, { count: "exact" })
    .eq("business_unit_id", businessUnitId)
    .eq("status_id", statusId)
    .order("created_at", { ascending: false })
    .range(offset, offset + limit - 1);

  if (constraint.tecnico) {
    query = applyTechFilter(query, constraint.tecnico);
  }
  if (constraint.orderIdsIn) {
    query = query.in("id", constraint.orderIdsIn);
  }
  if (constraint.dueBeforeIso) {
    query = query
      .not("estimated_delivery_at", "is", null)
      .lt("estimated_delivery_at", constraint.dueBeforeIso);
  }
  if (constraint.dueFromIso && constraint.dueToIso) {
    query = query
      .gte("estimated_delivery_at", constraint.dueFromIso)
      .lte("estimated_delivery_at", constraint.dueToIso);
  }
  if (constraint.dueIsNull) {
    query = query.is("estimated_delivery_at", null);
  }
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
    grupo?: FunnelGroupId;
    filtro?: BoardQuickFilter;
    tecnico?: string;
    statuses?: ReadonlyArray<KanbanStatus>;
  },
): Promise<{ orders: KanbanOrder[]; total: number; page: number }> {
  const pageSize = params.pageSize ?? LIST_PAGE_SIZE;
  const page = Math.max(1, params.page);
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  const [orFilter, constraint] = await Promise.all([
    buildOrderSearchFilter(supabase, params.q),
    resolveBoardFilterConstraint(supabase, businessUnitId, params.statuses, {
      statusCode: params.statusCode,
      grupo: params.grupo,
      filtro: params.filtro,
      tecnico: params.tecnico,
    }),
  ]);

  if (constraint.empty) {
    return { orders: [], total: 0, page };
  }

  let query = supabase
    .from("service_orders")
    .select(SERVICE_ORDER_SELECT, { count: "exact" })
    .eq("business_unit_id", businessUnitId)
    .order("created_at", { ascending: false })
    .range(from, to);

  if (constraint.allowedStatusIds) {
    query = query.in("status_id", constraint.allowedStatusIds);
  } else if (params.statusCode) {
    query = query.eq("service_order_statuses.code", params.statusCode);
  }

  if (constraint.tecnico) {
    query = applyTechFilter(query, constraint.tecnico);
  }
  if (constraint.orderIdsIn) {
    query = query.in("id", constraint.orderIdsIn);
  }
  if (constraint.dueBeforeIso) {
    query = query
      .not("estimated_delivery_at", "is", null)
      .lt("estimated_delivery_at", constraint.dueBeforeIso);
  }
  if (constraint.dueFromIso && constraint.dueToIso) {
    query = query
      .gte("estimated_delivery_at", constraint.dueFromIso)
      .lte("estimated_delivery_at", constraint.dueToIso);
  }
  if (constraint.dueIsNull) {
    query = query.is("estimated_delivery_at", null);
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

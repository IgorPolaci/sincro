import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  BENCH_STUCK_DAYS,
  CANCELLED_STATUS_CODES,
  CLOSED_STATUS_CODES,
  DELIVERED_STATUS_CODES,
  PRIORITY_STATUS_CODES,
  QUOTE_PENDING_STATUS_CODES,
  QUOTE_STALE_HOURS,
  READY_STATUS_CODES,
  STALE_PICKUP_NOTE_PREFIX,
} from "./dashboard-config";
import {
  ageBucket,
  bucketQuoteAge,
  bucketStalePickups,
  buildAlerts,
  classifyDelivery,
  classifyPickup,
  computeFunnel,
  computeSla,
  computeTechLoad,
  computeTriageSummary,
  daysBetween,
  endOfDaySP,
  hoursBetween,
  monthRangeSP,
  selectPriorityOrders,
  selectStuckBenchOrders,
  startOfDaySP,
  startOfIsoWeekSP,
  type AlertInputRow,
  type ComputedFunnel,
  type ComputedSla,
  type ComputedTechLoad,
  type DashboardAlert,
  type FunnelInputRow,
  type SlaInputRow,
  type StalePickupBuckets,
  type TechLoadInputRow,
  type TriageSummary,
} from "./dashboard-utils";
import {
  computeShortages,
  type ShortageItem,
  type ShortageOpenOrderInput,
  type ShortagePendingPartInput,
  type WaitingWithoutPartOrder,
} from "./reports/shortages";

type TypedSupabase = SupabaseClient<Database>;

function applyTechnicianFilter<
  T extends { eq: (col: string, val: string) => T; is: (col: string, val: null) => T },
>(query: T, technicianId?: string): T {
  if (!technicianId) return query;
  return technicianId === "none"
    ? query.is("assigned_technician_id", null)
    : query.eq("assigned_technician_id", technicianId);
}

export const DASHBOARD_LIST_LIMIT = 8;

export type DeliveryBoardItem = {
  id: string;
  number: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  modelName: string | null;
  estimatedDeliveryAt: string;
  statusCode: string;
  statusName: string;
  statusColor: string;
  technicianName: string | null;
  isWarranty: boolean;
  needsBilling: boolean;
  deliveryState: "late" | "today";
  publicToken: string | null;
};

export type DeliveriesBoardData = {
  items: DeliveryBoardItem[];
  lateCount: number;
  todayCount: number;
  noDeadlineCount: number;
  totalMatching: number;
};

type RawLifecycleDeliveryRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  estimated_delivery_at: string | null;
  is_warranty: boolean | null;
  total: number | null;
  advance_amount: number | null;
  status_code: string | null;
  status_name: string | null;
  status_color: string | null;
  public_token: string | null;
  customers: { name: string; phone: string | null; whatsapp: string | null } | null;
  profiles: { name: string } | null;
};

const EMPTY_DELIVERIES_BOARD: DeliveriesBoardData = {
  items: [],
  lateCount: 0,
  todayCount: 0,
  noDeadlineCount: 0,
  totalMatching: 0,
};

export async function fetchDeliveriesBoard(
  supabase: TypedSupabase,
  unitId: string,
  options?: { technicianId?: string },
): Promise<DeliveriesBoardData> {
  const now = new Date();
  const endTodayIso = endOfDaySP(now).toISOString();
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;

  const ordersQuery = applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,equipment_name,model_name,estimated_delivery_at,is_warranty,total,advance_amount,status_code,status_name,status_color,public_token,customers(name,phone,whatsapp),profiles(name)",
      )
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .not("estimated_delivery_at", "is", null)
      .lte("estimated_delivery_at", endTodayIso)
      .order("estimated_delivery_at", { ascending: true })
      .limit(200),
    options?.technicianId,
  );

  const noDeadlineQuery = applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select("id", { count: "exact", head: true })
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .is("estimated_delivery_at", null),
    options?.technicianId,
  );

  const [ordersRes, noDeadlineRes] = await Promise.all([ordersQuery, noDeadlineQuery]);

  if (ordersRes.error) {
    return EMPTY_DELIVERIES_BOARD;
  }

  const rows = (ordersRes.data ?? []) as unknown as RawLifecycleDeliveryRow[];
  let lateCount = 0;
  let todayCount = 0;
  const classifiedItems: DeliveryBoardItem[] = [];

  for (const row of rows) {
    if (!row.id || !row.number || !row.estimated_delivery_at || !row.status_code) continue;

    const classification = classifyDelivery(
      {
        estimated_delivery_at: row.estimated_delivery_at,
        status_code: row.status_code,
      },
      now,
    );

    if (classification === "none") continue;
    if (classification === "late") lateCount += 1;
    if (classification === "today") todayCount += 1;

    if (classifiedItems.length < DASHBOARD_LIST_LIMIT) {
      const remaining = Math.max(0, Number(row.total ?? 0) - Number(row.advance_amount ?? 0));
      const isWarranty = Boolean(row.is_warranty);

      classifiedItems.push({
        id: row.id,
        number: row.number,
        customerName: row.customers?.name ?? "Cliente não identificado",
        customerPhone: row.customers?.phone ?? null,
        customerWhatsapp: row.customers?.whatsapp ?? null,
        equipmentName: row.equipment_name ?? "Equipamento",
        modelName: row.model_name ?? null,
        estimatedDeliveryAt: row.estimated_delivery_at,
        statusCode: row.status_code,
        statusName: row.status_name ?? row.status_code,
        statusColor: row.status_color ?? "slate",
        technicianName: row.profiles?.name ?? null,
        isWarranty,
        needsBilling: !isWarranty && remaining > 0,
        deliveryState: classification,
        publicToken: row.public_token ?? null,
      });
    }
  }

  return {
    items: classifiedItems,
    lateCount,
    todayCount,
    noDeadlineCount: noDeadlineRes.count ?? 0,
    totalMatching: lateCount + todayCount,
  };
}

const EMPTY_FUNNEL: ComputedFunnel = computeFunnel([]);

export async function fetchFunnel(
  supabase: TypedSupabase,
  unitId: string,
  options?: { technicianId?: string },
): Promise<ComputedFunnel> {
  const now = new Date();
  const thirtyDaysAgoIso = new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000).toISOString();
  const cancelledInFilter = `(${CANCELLED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;
  const closedInList = CLOSED_STATUS_CODES.join(",");

  const { data, error } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select("status_code,status_entered_at,delivered_at")
      .eq("business_unit_id", unitId)
      .not("status_code", "in", cancelledInFilter)
      .or(`status_code.not.in.(${closedInList}),delivered_at.gte.${thirtyDaysAgoIso}`)
      .limit(1000),
    options?.technicianId,
  );

  if (error) {
    return EMPTY_FUNNEL;
  }

  return computeFunnel((data ?? []) as FunnelInputRow[], now);
}

export type StalePickupItem = {
  id: string;
  number: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  modelName: string | null;
  readyAt: string;
  daysWaiting: number;
  bucketId: "recent" | "7_14" | "15_29" | "30_plus";
  bucketTone: "emerald" | "cyan" | "amber" | "red";
  reminderTone: "friendly" | "firm" | "final";
  remainingAmount: number | null;
  lastContactAt: string | null;
  publicToken: string | null;
};

export type StalePickupsData = {
  items: StalePickupItem[];
  buckets: Omit<StalePickupBuckets, "receivableTotal">;
  receivableTotal: number | null;
};

type RawStalePickupRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  ready_at: string | null;
  status_entered_at: string | null;
  created_at: string | null;
  total: number | null;
  advance_amount: number | null;
  public_token: string | null;
  customers: { name: string; phone: string | null; whatsapp: string | null } | null;
};

const EMPTY_STALE_PICKUPS: StalePickupsData = {
  items: [],
  buckets: {
    recent: 0,
    "7_14": 0,
    "15_29": 0,
    "30_plus": 0,
    totalCount: 0,
  },
  receivableTotal: null,
};

export async function fetchStalePickups(
  supabase: TypedSupabase,
  unitId: string,
  options: { canViewRevenue: boolean; technicianId?: string },
): Promise<StalePickupsData> {
  const { data, error } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,equipment_name,model_name,ready_at,status_entered_at,created_at,total,advance_amount,public_token,customers(name,phone,whatsapp)",
      )
      .eq("business_unit_id", unitId)
      .in("status_code", [...READY_STATUS_CODES])
      .order("ready_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: true })
      .limit(200),
    options.technicianId,
  );

  if (error) {
    return EMPTY_STALE_PICKUPS;
  }

  const now = new Date();
  const rows = ((data ?? []) as unknown as RawStalePickupRow[]).filter(
    (row) => Boolean(row.id && row.number),
  );
  const summary = bucketStalePickups(rows, now);

  const sortedOldest = [...rows].sort((a, b) => {
    const aDate = a.ready_at ?? a.status_entered_at ?? a.created_at ?? "";
    const bDate = b.ready_at ?? b.status_entered_at ?? b.created_at ?? "";
    return aDate.localeCompare(bDate);
  });

  const topRows = sortedOldest.slice(0, DASHBOARD_LIST_LIMIT);
  const topIds = topRows.map((row) => row.id!).filter(Boolean);

  const lastContactMap = new Map<string, string>();
  if (topIds.length > 0) {
    const { data: notesData } = await supabase
      .from("service_order_notes")
      .select("service_order_id,created_at")
      .eq("business_unit_id", unitId)
      .in("service_order_id", topIds)
      .ilike("note", `${STALE_PICKUP_NOTE_PREFIX}%`)
      .order("created_at", { ascending: false });

    for (const note of notesData ?? []) {
      if (!lastContactMap.has(note.service_order_id)) {
        lastContactMap.set(note.service_order_id, note.created_at);
      }
    }
  }

  const items: StalePickupItem[] = topRows.map((row) => {
    const refDate = row.ready_at ?? row.status_entered_at ?? row.created_at ?? now.toISOString();
    const daysWaiting = Math.max(0, Math.floor(daysBetween(refDate, now)));
    const bucket = ageBucket(daysWaiting);
    const reminderTone =
      daysWaiting >= 30 ? "final" : daysWaiting >= 15 ? "firm" : "friendly";
    const remaining = Math.max(0, Number(row.total ?? 0) - Number(row.advance_amount ?? 0));

    return {
      id: row.id!,
      number: row.number!,
      customerName: row.customers?.name ?? "Cliente não identificado",
      customerPhone: row.customers?.phone ?? null,
      customerWhatsapp: row.customers?.whatsapp ?? null,
      equipmentName: row.equipment_name ?? "Equipamento",
      modelName: row.model_name ?? null,
      readyAt: refDate,
      daysWaiting,
      bucketId: bucket.id,
      bucketTone: bucket.tone,
      reminderTone,
      remainingAmount: options.canViewRevenue ? remaining : null,
      lastContactAt: lastContactMap.get(row.id!) ?? null,
      publicToken: row.public_token ?? null,
    };
  });

  return {
    items,
    buckets: {
      recent: summary.recent,
      "7_14": summary["7_14"],
      "15_29": summary["15_29"],
      "30_plus": summary["30_plus"],
      totalCount: summary.totalCount,
    },
    receivableTotal: options.canViewRevenue ? summary.receivableTotal : null,
  };
}

export type PendingQuoteItem = {
  id: string;
  number: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  modelName: string | null;
  approvalRequestedAt: string;
  hoursWaiting: number;
  total: number | null;
  publicToken: string | null;
};

export type PendingQuotesData = {
  items: PendingQuoteItem[];
  buckets: {
    "48_72h": number;
    "3_7d": number;
    over_7d: number;
  };
  totalCount: number;
  totalAmount: number | null;
};

type RawPendingQuoteRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  approval_requested_at: string | null;
  total: number | null;
  public_token: string | null;
  customers: { name: string; phone: string | null; whatsapp: string | null } | null;
};

const EMPTY_PENDING_QUOTES: PendingQuotesData = {
  items: [],
  buckets: {
    "48_72h": 0,
    "3_7d": 0,
    over_7d: 0,
  },
  totalCount: 0,
  totalAmount: null,
};

export async function fetchPendingQuotes(
  supabase: TypedSupabase,
  unitId: string,
  options: { canViewRevenue: boolean; technicianId?: string },
): Promise<PendingQuotesData> {
  const now = new Date();
  const cutoffIso = new Date(
    now.getTime() - QUOTE_STALE_HOURS * 60 * 60 * 1000,
  ).toISOString();

  const { data, error } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,equipment_name,model_name,approval_requested_at,total,public_token,customers(name,phone,whatsapp)",
      )
      .eq("business_unit_id", unitId)
      .in("status_code", [...QUOTE_PENDING_STATUS_CODES])
      .not("approval_requested_at", "is", null)
      .lt("approval_requested_at", cutoffIso)
      .order("approval_requested_at", { ascending: true })
      .limit(200),
    options.technicianId,
  );

  if (error) {
    return EMPTY_PENDING_QUOTES;
  }

  const rows = ((data ?? []) as unknown as RawPendingQuoteRow[]).filter(
    (row) => Boolean(row.id && row.number && row.approval_requested_at),
  );

  const buckets = {
    "48_72h": 0,
    "3_7d": 0,
    over_7d: 0,
  };
  let totalAmount = 0;

  for (const row of rows) {
    const hours = Math.max(0, hoursBetween(row.approval_requested_at!, now));
    const bucket = bucketQuoteAge(hours);
    if (bucket) {
      buckets[bucket.id] += 1;
    }
    totalAmount += Math.max(0, Number(row.total ?? 0));
  }

  const items: PendingQuoteItem[] = rows.slice(0, DASHBOARD_LIST_LIMIT).map((row) => ({
    id: row.id!,
    number: row.number!,
    customerName: row.customers?.name ?? "Cliente não identificado",
    customerPhone: row.customers?.phone ?? null,
    customerWhatsapp: row.customers?.whatsapp ?? null,
    equipmentName: row.equipment_name ?? "Equipamento",
    modelName: row.model_name ?? null,
    approvalRequestedAt: row.approval_requested_at!,
    hoursWaiting: Math.max(0, hoursBetween(row.approval_requested_at!, now)),
    total: options.canViewRevenue ? Math.max(0, Number(row.total ?? 0)) : null,
    publicToken: row.public_token ?? null,
  }));

  return {
    items,
    buckets,
    totalCount: rows.length,
    totalAmount: options.canViewRevenue ? totalAmount : null,
  };
}

const EMPTY_SLA: ComputedSla = computeSla([]);

export async function fetchSla(
  supabase: TypedSupabase,
  unitId: string,
): Promise<ComputedSla> {
  const now = new Date();
  const sixMonthsStartIso = monthRangeSP(-5, now).startIso;

  const { data, error } = await supabase
    .from("service_order_lifecycle")
    .select("created_at,ready_at,delivered_at,estimated_delivery_at")
    .eq("business_unit_id", unitId)
    .or(`ready_at.gte.${sixMonthsStartIso},delivered_at.gte.${sixMonthsStartIso}`)
    .limit(2000);

  if (error) {
    return EMPTY_SLA;
  }

  return computeSla((data ?? []) as SlaInputRow[], now);
}

const EMPTY_TECH_LOAD: ComputedTechLoad = computeTechLoad([], []);

export async function fetchTechLoad(
  supabase: TypedSupabase,
  unitId: string,
): Promise<ComputedTechLoad> {
  const now = new Date();
  const monthStart = monthRangeSP(0, now).start;
  const weekStart = startOfIsoWeekSP(now);
  const earliestIso =
    weekStart.getTime() < monthStart.getTime()
      ? weekStart.toISOString()
      : monthStart.toISOString();

  const cancelledInFilter = `(${CANCELLED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;
  const closedInList = CLOSED_STATUS_CODES.join(",");

  const { data, error } = await supabase
    .from("service_order_lifecycle")
    .select("assigned_technician_id,status_code,estimated_delivery_at,delivered_at")
    .eq("business_unit_id", unitId)
    .not("status_code", "in", cancelledInFilter)
    .or(`status_code.not.in.(${closedInList}),delivered_at.gte.${earliestIso}`)
    .limit(1000);

  if (error) {
    return EMPTY_TECH_LOAD;
  }

  const rows = (data ?? []) as TechLoadInputRow[];
  const techIds = Array.from(
    new Set(
      rows
        .map((row) => row.assigned_technician_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  let profiles: Array<{ id: string; name: string }> = [];
  if (techIds.length > 0) {
    const { data: profileRows } = await supabase
      .from("profiles")
      .select("id,name")
      .in("id", techIds);
    profiles = (profileRows ?? []) as Array<{ id: string; name: string }>;
  }

  return computeTechLoad(rows, profiles, now);
}

export type ScheduledPickupItem = {
  id: string;
  number: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  modelName: string | null;
  pickupScheduledAt: string;
  statusCode: string;
  statusName: string;
  isWarranty: boolean;
  needsBilling: boolean;
  remainingAmount: number | null;
  pickupState: "overdue" | "today" | "tomorrow";
  publicToken: string | null;
};

export type PickupsTodayData = {
  items: ScheduledPickupItem[];
  todayCount: number;
  overdueCount: number;
  tomorrowCount: number;
};

type RawScheduledPickupRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  pickup_scheduled_at: string | null;
  status_code: string | null;
  status_name: string | null;
  is_warranty: boolean | null;
  total: number | null;
  advance_amount: number | null;
  public_token: string | null;
  customers: { name: string; phone: string | null; whatsapp: string | null } | null;
};

const EMPTY_PICKUPS_TODAY: PickupsTodayData = {
  items: [],
  todayCount: 0,
  overdueCount: 0,
  tomorrowCount: 0,
};

export async function fetchPickupsToday(
  supabase: TypedSupabase,
  unitId: string,
  options: { canViewRevenue: boolean; technicianId?: string },
): Promise<PickupsTodayData> {
  const now = new Date();
  const tomorrowEndIso = endOfDaySP(new Date(endOfDaySP(now).getTime() + 1000)).toISOString();
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;

  const { data, error } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,equipment_name,model_name,pickup_scheduled_at,status_code,status_name,is_warranty,total,advance_amount,public_token,customers(name,phone,whatsapp)",
      )
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .not("pickup_scheduled_at", "is", null)
      .lte("pickup_scheduled_at", tomorrowEndIso)
      .order("pickup_scheduled_at", { ascending: true })
      .limit(100),
    options.technicianId,
  );

  if (error) {
    return EMPTY_PICKUPS_TODAY;
  }

  let todayCount = 0;
  let overdueCount = 0;
  let tomorrowCount = 0;
  const items: ScheduledPickupItem[] = [];

  for (const row of (data ?? []) as unknown as RawScheduledPickupRow[]) {
    if (!row.id || !row.number || !row.pickup_scheduled_at || !row.status_code) continue;

    const classification = classifyPickup(
      {
        pickup_scheduled_at: row.pickup_scheduled_at,
        status_code: row.status_code,
      },
      now,
    );

    if (classification === "overdue") overdueCount += 1;
    else if (classification === "today") todayCount += 1;
    else if (classification === "tomorrow") tomorrowCount += 1;
    else continue;

    if (items.length < DASHBOARD_LIST_LIMIT) {
      const remaining = Math.max(0, Number(row.total ?? 0) - Number(row.advance_amount ?? 0));
      const isWarranty = Boolean(row.is_warranty);

      items.push({
        id: row.id,
        number: row.number,
        customerName: row.customers?.name ?? "Cliente não identificado",
        customerPhone: row.customers?.phone ?? null,
        customerWhatsapp: row.customers?.whatsapp ?? null,
        equipmentName: row.equipment_name ?? "Equipamento",
        modelName: row.model_name ?? null,
        pickupScheduledAt: row.pickup_scheduled_at,
        statusCode: row.status_code,
        statusName: row.status_name ?? row.status_code,
        isWarranty,
        needsBilling: !isWarranty && remaining > 0,
        remainingAmount: options.canViewRevenue ? remaining : null,
        pickupState: classification,
        publicToken: row.public_token ?? null,
      });
    }
  }

  return {
    items,
    todayCount,
    overdueCount,
    tomorrowCount,
  };
}

export async function fetchAlertSummary(
  supabase: TypedSupabase,
  unitId: string,
): Promise<DashboardAlert[]> {
  try {
    const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;
    const { data, error } = await supabase
      .from("service_order_lifecycle")
      .select(
        "status_code,status_entered_at,approval_requested_at,ready_at,estimated_delivery_at",
      )
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .limit(1000);

    if (error) return [];
    return buildAlerts((data ?? []) as AlertInputRow[], new Date());
  } catch {
    return [];
  }
}

export async function fetchDeliveredTodayCount(
  supabase: TypedSupabase,
  unitId: string,
): Promise<number> {
  try {
    const now = new Date();
    const { count, error } = await supabase
      .from("service_order_lifecycle")
      .select("id", { count: "exact", head: true })
      .eq("business_unit_id", unitId)
      .in("status_code", [...DELIVERED_STATUS_CODES])
      .gte("delivered_at", startOfDaySP(now).toISOString())
      .lte("delivered_at", endOfDaySP(now).toISOString());

    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export async function fetchMonitoringTechnicians(
  supabase: TypedSupabase,
): Promise<Array<{ id: string; name: string }>> {
  const { data, error } = await supabase
    .from("profiles")
    .select("id,name")
    .eq("active", true)
    .order("name", { ascending: true });

  if (error || !data) return [];
  return data.map((row) => ({ id: row.id, name: row.name }));
}

export type TriagePendingItem = {
  id: string;
  number: string;
  customerName: string;
  equipmentName: string;
  modelName: string | null;
  statusName: string;
  missingTech: boolean;
  missingDeadline: boolean;
  createdAt: string;
};

export type TriagePendingData = {
  summary: TriageSummary;
  items: TriagePendingItem[];
};

type RawTriageRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  status_code: string | null;
  status_name: string | null;
  assigned_technician_id: string | null;
  estimated_delivery_at: string | null;
  created_at: string | null;
  customers: { name: string } | null;
};

const EMPTY_TRIAGE_PENDING: TriagePendingData = {
  summary: {
    totalOpen: 0,
    withoutTechnician: 0,
    withoutDeadline: 0,
    missingBoth: 0,
  },
  items: [],
};

export async function fetchTriagePending(
  supabase: TypedSupabase,
  unitId: string,
  options?: { technicianId?: string },
): Promise<TriagePendingData> {
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;

  const { data, error } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,equipment_name,model_name,status_code,status_name,assigned_technician_id,estimated_delivery_at,created_at,customers(name)",
      )
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .order("created_at", { ascending: true })
      .limit(500),
    options?.technicianId,
  );

  if (error) {
    return EMPTY_TRIAGE_PENDING;
  }

  const rows = ((data ?? []) as unknown as RawTriageRow[]).filter((row) =>
    Boolean(row.id && row.number),
  );
  const summary = computeTriageSummary(rows);
  const items: TriagePendingItem[] = [];

  for (const row of rows) {
    const missingTech = !row.assigned_technician_id;
    const missingDeadline = !row.estimated_delivery_at;
    if (!missingTech && !missingDeadline) continue;
    items.push({
      id: row.id!,
      number: row.number!,
      customerName: row.customers?.name ?? "Cliente não identificado",
      equipmentName: row.equipment_name ?? "Equipamento",
      modelName: row.model_name ?? null,
      statusName: row.status_name ?? row.status_code ?? "Em aberto",
      missingTech,
      missingDeadline,
      createdAt: row.created_at ?? new Date().toISOString(),
    });
    if (items.length >= DASHBOARD_LIST_LIMIT) break;
  }

  return { summary, items };
}

export type StuckBenchOrderItem = {
  id: string;
  number: string;
  customerName: string;
  equipmentName: string;
  modelName: string | null;
  statusName: string;
  statusColor: string;
  technicianName: string | null;
  daysStuck: number;
  groupLabel: string;
  estimatedDeliveryAt: string | null;
};

export type StuckBenchData = {
  totalCount: number;
  minDays: number;
  items: StuckBenchOrderItem[];
};

type RawStuckBenchRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  status_code: string | null;
  status_name: string | null;
  status_color: string | null;
  status_entered_at: string | null;
  created_at: string | null;
  estimated_delivery_at: string | null;
  customers: { name: string } | null;
  profiles: { name: string } | null;
};

const EMPTY_STUCK_BENCH: StuckBenchData = {
  totalCount: 0,
  minDays: BENCH_STUCK_DAYS,
  items: [],
};

export async function fetchStuckBenchOrders(
  supabase: TypedSupabase,
  unitId: string,
  options?: { technicianId?: string },
): Promise<StuckBenchData> {
  const now = new Date();
  const cutoffIso = new Date(
    now.getTime() - BENCH_STUCK_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;

  const { data, error } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,equipment_name,model_name,status_code,status_name,status_color,status_entered_at,created_at,estimated_delivery_at,customers(name),profiles(name)",
      )
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .lte("status_entered_at", cutoffIso)
      .order("status_entered_at", { ascending: true })
      .limit(200),
    options?.technicianId,
  );

  if (error) {
    return EMPTY_STUCK_BENCH;
  }

  const rows = ((data ?? []) as unknown as RawStuckBenchRow[]).filter((row) =>
    Boolean(row.id && row.number),
  );
  const selected = selectStuckBenchOrders(rows, now, BENCH_STUCK_DAYS);

  return {
    totalCount: selected.totalCount,
    minDays: BENCH_STUCK_DAYS,
    items: selected.items.slice(0, DASHBOARD_LIST_LIMIT).map((row) => ({
      id: row.id!,
      number: row.number!,
      customerName: row.customers?.name ?? "Cliente não identificado",
      equipmentName: row.equipment_name ?? "Equipamento",
      modelName: row.model_name ?? null,
      statusName: row.status_name ?? row.status_code ?? "Em aberto",
      statusColor: row.status_color ?? "slate",
      technicianName: row.profiles?.name ?? null,
      daysStuck: row.daysStuck,
      groupLabel: row.groupLabel,
      estimatedDeliveryAt: row.estimated_delivery_at ?? null,
    })),
  };
}

export type PriorityOrderListItem = {
  id: string;
  number: string;
  customerName: string;
  equipmentName: string;
  modelName: string | null;
  statusName: string;
  statusColor: string;
  technicianName: string | null;
  kind: "warranty" | "reopened";
  daysInStage: number;
  estimatedDeliveryAt: string | null;
};

export type PriorityOrdersData = {
  totalCount: number;
  warrantyCount: number;
  reopenedCount: number;
  items: PriorityOrderListItem[];
};

type RawPriorityOrderRow = {
  id: string | null;
  number: string | null;
  equipment_name: string | null;
  model_name: string | null;
  status_code: string | null;
  status_name: string | null;
  status_color: string | null;
  is_warranty: boolean | null;
  status_entered_at: string | null;
  created_at: string | null;
  estimated_delivery_at: string | null;
  customers: { name: string } | null;
  profiles: { name: string } | null;
};

const EMPTY_PRIORITY_ORDERS: PriorityOrdersData = {
  totalCount: 0,
  warrantyCount: 0,
  reopenedCount: 0,
  items: [],
};

export async function fetchPriorityOrders(
  supabase: TypedSupabase,
  unitId: string,
  options?: { technicianId?: string },
): Promise<PriorityOrdersData> {
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;
  const priorityInList = PRIORITY_STATUS_CODES.join(",");

  const { data, error } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,equipment_name,model_name,status_code,status_name,status_color,is_warranty,status_entered_at,created_at,estimated_delivery_at,customers(name),profiles(name)",
      )
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .or(`is_warranty.eq.true,status_code.in.(${priorityInList})`)
      .order("status_entered_at", { ascending: true })
      .limit(100),
    options?.technicianId,
  );

  if (error) {
    return EMPTY_PRIORITY_ORDERS;
  }

  const now = new Date();
  const rows = ((data ?? []) as unknown as RawPriorityOrderRow[]).filter((row) =>
    Boolean(row.id && row.number),
  );
  const selected = selectPriorityOrders(rows, now);

  return {
    totalCount: selected.totalCount,
    warrantyCount: selected.warrantyCount,
    reopenedCount: selected.reopenedCount,
    items: selected.items.slice(0, DASHBOARD_LIST_LIMIT).map((row) => ({
      id: row.id!,
      number: row.number!,
      customerName: row.customers?.name ?? "Cliente não identificado",
      equipmentName: row.equipment_name ?? "Equipamento",
      modelName: row.model_name ?? null,
      statusName: row.status_name ?? row.status_code ?? "Em aberto",
      statusColor: row.status_color ?? "slate",
      technicianName: row.profiles?.name ?? null,
      kind: row.kind,
      daysInStage: row.daysInStage,
      estimatedDeliveryAt: row.estimated_delivery_at ?? null,
    })),
  };
}

export type PartsBlockingSummaryData = {
  items: ShortageItem[];
  totalShortageItems: number;
  totalMissingUnits: number;
  totalBlockedOrders: number;
  totalBlockedRevenue: number | null;
  waitingWithoutPartsCount: number;
  waitingWithoutParts: WaitingWithoutPartOrder[];
};

type RawShortageOpenOrderRow = {
  id: string | null;
  number: string | null;
  status_code: string | null;
  status_entered_at: string | null;
  estimated_delivery_at: string | null;
  total: number | null;
  customers: { name: string } | null;
};

const EMPTY_PARTS_BLOCKING: PartsBlockingSummaryData = {
  items: [],
  totalShortageItems: 0,
  totalMissingUnits: 0,
  totalBlockedOrders: 0,
  totalBlockedRevenue: null,
  waitingWithoutPartsCount: 0,
  waitingWithoutParts: [],
};

export async function fetchPartsBlockingSummary(
  supabase: TypedSupabase,
  unitId: string,
  options: { canViewRevenue: boolean; technicianId?: string },
): Promise<PartsBlockingSummaryData> {
  const closedInFilter = `(${CLOSED_STATUS_CODES.map((code) => `"${code}"`).join(",")})`;

  const { data: openOrdersData, error: openError } = await applyTechnicianFilter(
    supabase
      .from("service_order_lifecycle")
      .select(
        "id,number,status_code,status_entered_at,estimated_delivery_at,total,customers(name)",
      )
      .eq("business_unit_id", unitId)
      .not("status_code", "in", closedInFilter)
      .limit(1000),
    options.technicianId,
  );

  if (openError) {
    return EMPTY_PARTS_BLOCKING;
  }

  const openOrders: ShortageOpenOrderInput[] = (
    (openOrdersData ?? []) as unknown as RawShortageOpenOrderRow[]
  )
    .filter((row) => Boolean(row.id && row.number && row.status_code))
    .map((row) => ({
      id: row.id!,
      number: row.number!,
      customer_name: row.customers?.name ?? "Cliente não identificado",
      status_code: row.status_code!,
      status_entered_at: row.status_entered_at,
      estimated_delivery_at: row.estimated_delivery_at,
      total: row.total,
    }));

  const openIds = openOrders.map((order) => order.id);
  let pendingParts: ShortagePendingPartInput[] = [];
  const inventoryMap = new Map<string, number>();

  if (openIds.length > 0) {
    const { data: partsData } = await supabase
      .from("service_order_parts")
      .select("service_order_id,product_id,product_name,sku,quantity,inventory_applied")
      .eq("business_unit_id", unitId)
      .eq("inventory_applied", false)
      .is("removed_at", null)
      .in("service_order_id", openIds.slice(0, 500));

    pendingParts = (partsData ?? []) as ShortagePendingPartInput[];
    const productIds = Array.from(new Set(pendingParts.map((part) => part.product_id)));

    if (productIds.length > 0) {
      const { data: inventoryData } = await supabase
        .from("inventory")
        .select("product_id,quantity")
        .eq("business_unit_id", unitId)
        .in("product_id", productIds);

      for (const row of inventoryData ?? []) {
        inventoryMap.set(row.product_id, Number(row.quantity ?? 0));
      }
    }
  }

  const report = computeShortages({
    openOrders,
    pendingParts,
    inventoryByProductId: inventoryMap,
  });

  return {
    items: report.items.slice(0, DASHBOARD_LIST_LIMIT),
    totalShortageItems: report.items.length,
    totalMissingUnits: report.totalMissingUnits,
    totalBlockedOrders: report.totalBlockedOrders,
    totalBlockedRevenue: options.canViewRevenue ? report.totalBlockedRevenue : null,
    waitingWithoutPartsCount: report.waitingWithoutParts.length,
    waitingWithoutParts: report.waitingWithoutParts.slice(0, 4),
  };
}

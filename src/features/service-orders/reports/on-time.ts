import {
  daysBetween,
  getIsoWeekInfoSP,
} from "@/features/service-orders/dashboard-utils";

export type OnTimeInputRow = {
  id: string;
  number: string;
  equipment_name: string | null;
  customer_name?: string | null;
  assigned_technician_id: string | null;
  technician_name?: string | null;
  delivered_at: string | null;
  estimated_delivery_at: string | null;
};

export type OnTimeWeeklyPoint = {
  key: string;
  label: string;
  onTime: number;
  late: number;
  withoutDeadline: number;
  total: number;
};

export type OnTimeTechRow = {
  technicianId: string | null;
  name: string;
  deliveredCount: number;
  withDeadlineCount: number;
  onTimeCount: number;
  lateCount: number;
  onTimePct: number | null;
  avgLateDays: number | null;
};

export type OnTimeLateOrder = {
  id: string;
  number: string;
  customerName: string;
  equipmentName: string;
  technicianName: string;
  deliveredAt: string;
  estimatedDeliveryAt: string;
  lateDays: number;
};

export type ComputedOnTime = {
  deliveredCount: number;
  withDeadlineCount: number;
  withoutDeadlineCount: number;
  onTimeCount: number;
  lateCount: number;
  onTimePct: number | null;
  avgLateDays: number | null;
  weekly: OnTimeWeeklyPoint[];
  byTechnician: OnTimeTechRow[];
  topLateOrders: OnTimeLateOrder[];
};

export function computeOnTime(
  rows: ReadonlyArray<OnTimeInputRow>,
  range: { start: Date; end: Date },
): ComputedOnTime {
  const startMs = range.start.getTime();
  const endMs = range.end.getTime();

  let deliveredCount = 0;
  let withDeadlineCount = 0;
  let withoutDeadlineCount = 0;
  let onTimeCount = 0;
  let lateCount = 0;
  let lateDaysSum = 0;

  const weeklyMap = new Map<string, OnTimeWeeklyPoint>();
  const techMap = new Map<
    string,
    {
      technicianId: string | null;
      name: string;
      deliveredCount: number;
      withDeadlineCount: number;
      onTimeCount: number;
      lateCount: number;
      lateDaysSum: number;
    }
  >();
  const lateOrders: OnTimeLateOrder[] = [];

  for (const row of rows) {
    if (!row.delivered_at) continue;
    const deliveredDate = new Date(row.delivered_at);
    const deliveredMs = deliveredDate.getTime();
    if (Number.isNaN(deliveredMs) || deliveredMs < startMs || deliveredMs > endMs) {
      continue;
    }

    deliveredCount += 1;

    const week = getIsoWeekInfoSP(deliveredDate);
    let weekEntry = weeklyMap.get(week.key);
    if (!weekEntry) {
      weekEntry = {
        key: week.key,
        label: week.label,
        onTime: 0,
        late: 0,
        withoutDeadline: 0,
        total: 0,
      };
      weeklyMap.set(week.key, weekEntry);
    }
    weekEntry.total += 1;

    const techKey = row.assigned_technician_id ?? "none";
    let techEntry = techMap.get(techKey);
    if (!techEntry) {
      techEntry = {
        technicianId: row.assigned_technician_id,
        name: row.assigned_technician_id
          ? (row.technician_name?.trim() || "Técnico")
          : "Sem técnico",
        deliveredCount: 0,
        withDeadlineCount: 0,
        onTimeCount: 0,
        lateCount: 0,
        lateDaysSum: 0,
      };
      techMap.set(techKey, techEntry);
    }
    techEntry.deliveredCount += 1;

    const dueDate = row.estimated_delivery_at ? new Date(row.estimated_delivery_at) : null;
    const hasValidDue = dueDate !== null && !Number.isNaN(dueDate.getTime());

    if (!hasValidDue) {
      withoutDeadlineCount += 1;
      weekEntry.withoutDeadline += 1;
      continue;
    }

    withDeadlineCount += 1;
    techEntry.withDeadlineCount += 1;

    if (deliveredMs <= dueDate.getTime()) {
      onTimeCount += 1;
      weekEntry.onTime += 1;
      techEntry.onTimeCount += 1;
    } else {
      const lateDays = Math.max(0, daysBetween(dueDate, deliveredDate));
      lateCount += 1;
      lateDaysSum += lateDays;
      weekEntry.late += 1;
      techEntry.lateCount += 1;
      techEntry.lateDaysSum += lateDays;

      lateOrders.push({
        id: row.id,
        number: row.number,
        customerName: row.customer_name?.trim() || "Cliente não identificado",
        equipmentName: row.equipment_name?.trim() || "Equipamento",
        technicianName: techEntry.name,
        deliveredAt: row.delivered_at,
        estimatedDeliveryAt: row.estimated_delivery_at!,
        lateDays,
      });
    }
  }

  const weekly = Array.from(weeklyMap.values()).sort((a, b) => a.key.localeCompare(b.key));

  const byTechnician: OnTimeTechRow[] = Array.from(techMap.values())
    .map((entry) => ({
      technicianId: entry.technicianId,
      name: entry.name,
      deliveredCount: entry.deliveredCount,
      withDeadlineCount: entry.withDeadlineCount,
      onTimeCount: entry.onTimeCount,
      lateCount: entry.lateCount,
      onTimePct:
        entry.withDeadlineCount > 0
          ? (entry.onTimeCount / entry.withDeadlineCount) * 100
          : null,
      avgLateDays:
        entry.lateCount > 0 ? entry.lateDaysSum / entry.lateCount : null,
    }))
    .sort(
      (a, b) =>
        b.deliveredCount - a.deliveredCount || a.name.localeCompare(b.name, "pt-BR"),
    );

  const topLateOrders = lateOrders
    .sort((a, b) => b.lateDays - a.lateDays)
    .slice(0, 10);

  return {
    deliveredCount,
    withDeadlineCount,
    withoutDeadlineCount,
    onTimeCount,
    lateCount,
    onTimePct:
      withDeadlineCount > 0 ? (onTimeCount / withDeadlineCount) * 100 : null,
    avgLateDays: lateCount > 0 ? lateDaysSum / lateCount : null,
    weekly,
    byTechnician,
    topLateOrders,
  };
}

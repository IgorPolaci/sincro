import {
  BENCH_STUCK_DAYS,
  BENCH_STUCK_GROUP_IDS,
  BOTTLENECK_ELIGIBLE_GROUP_IDS,
  FUNNEL_GROUPS,
  OTHER_FUNNEL_GROUP,
  PARTS_WAITING_STATUS_CODES,
  PRIORITY_STATUS_CODES,
  QUOTE_PENDING_STATUS_CODES,
  QUOTE_STALE_HOURS,
  REOPENED_STATUS_CODES,
  STALE_PICKUP_DAYS,
  TECH_OVERLOAD_FACTOR,
  groupOfStatus,
  isDeliveredStatus,
  isOpenStatus,
  isReadyStatus,
  type FunnelGroupId,
  type FunnelTone,
} from "./dashboard-config";

export const SP_TIMEZONE = "America/Sao_Paulo";

type DateParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const spFormatter = new Intl.DateTimeFormat("en-US", {
  timeZone: SP_TIMEZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function toValidDate(input: Date | string | null | undefined): Date | null {
  if (input === null || input === undefined) return null;
  const date = input instanceof Date ? new Date(input.getTime()) : new Date(input);
  return Number.isNaN(date.getTime()) ? null : date;
}

function getSPParts(date: Date): DateParts {
  const parts = spFormatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (part.type !== "literal") {
      map[part.type] = Number.parseInt(part.value, 10);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

/** Converte um horário local (wall-clock) de America/Sao_Paulo para instante UTC. */
function zonedSPToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
  ms: number,
): Date {
  const targetUtcAsWall = Date.UTC(year, month - 1, day, hour, minute, second, ms);
  let guess = targetUtcAsWall + 3 * 60 * 60 * 1000;

  for (let i = 0; i < 2; i += 1) {
    const actual = getSPParts(new Date(guess));
    const actualAsWall = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second,
      ms,
    );
    const diff = targetUtcAsWall - actualAsWall;
    if (diff === 0) break;
    guess += diff;
  }

  return new Date(guess);
}

export function startOfDaySP(date: Date | string = new Date()): Date {
  const valid = toValidDate(date) ?? new Date();
  const { year, month, day } = getSPParts(valid);
  return zonedSPToUtc(year, month, day, 0, 0, 0, 0);
}

export function endOfDaySP(date: Date | string = new Date()): Date {
  const valid = toValidDate(date) ?? new Date();
  const { year, month, day } = getSPParts(valid);
  return zonedSPToUtc(year, month, day, 23, 59, 59, 999);
}

export function monthRangeSP(
  offset = 0,
  reference: Date | string = new Date(),
): {
  start: Date;
  end: Date;
  startIso: string;
  endIso: string;
  year: number;
  month: number;
} {
  const valid = toValidDate(reference) ?? new Date();
  const { year: baseYear, month: baseMonth } = getSPParts(valid);
  const shifted = new Date(Date.UTC(baseYear, baseMonth - 1 + offset, 1));
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const start = zonedSPToUtc(year, month, 1, 0, 0, 0, 0);
  const end = zonedSPToUtc(year, month, lastDay, 23, 59, 59, 999);

  return {
    start,
    end,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    year,
    month,
  };
}

export function hoursBetween(from: Date | string, to: Date | string = new Date()): number {
  const start = toValidDate(from);
  const end = toValidDate(to);
  if (!start || !end) return 0;
  return (end.getTime() - start.getTime()) / (1000 * 60 * 60);
}

export function daysBetween(from: Date | string, to: Date | string = new Date()): number {
  return hoursBetween(from, to) / 24;
}

export function isLate(
  estimatedDeliveryAt: Date | string | null | undefined,
  statusCode?: string | null,
  now: Date = new Date(),
): boolean {
  if (statusCode && !isOpenStatus(statusCode)) return false;
  const due = toValidDate(estimatedDeliveryAt);
  if (!due) return false;
  return due.getTime() < now.getTime();
}

export function isDueToday(
  estimatedDeliveryAt: Date | string | null | undefined,
  statusCode?: string | null,
  now: Date = new Date(),
): boolean {
  if (statusCode && !isOpenStatus(statusCode)) return false;
  const due = toValidDate(estimatedDeliveryAt);
  if (!due) return false;
  const start = startOfDaySP(now).getTime();
  const end = endOfDaySP(now).getTime();
  const dueTime = due.getTime();
  return dueTime >= start && dueTime <= end;
}

export type DeliveryClassification = "late" | "today" | "none";

export function classifyDelivery(
  order: {
    estimated_delivery_at?: Date | string | null;
    estimatedDeliveryAt?: Date | string | null;
    status_code?: string | null;
    statusCode?: string | null;
  },
  now: Date = new Date(),
): DeliveryClassification {
  const due = order.estimated_delivery_at ?? order.estimatedDeliveryAt ?? null;
  const statusCode = order.status_code ?? order.statusCode;

  if (isLate(due, statusCode, now)) return "late";
  if (isDueToday(due, statusCode, now)) return "today";
  return "none";
}

export function formatTodayHourSP(date: Date | string): string {
  const valid = toValidDate(date);
  if (!valid) return "hoje";
  const { hour, minute } = getSPParts(valid);
  if (minute === 0) return `hoje ${hour}h`;
  return `hoje ${hour}h${String(minute).padStart(2, "0")}`;
}

export type AgeBucketResult = {
  id: "recent" | "7_14" | "15_29" | "30_plus";
  label: string;
  tone: "emerald" | "cyan" | "amber" | "red";
  reminderTone: "friendly" | "firm" | "final" | null;
};

export function ageBucket(days: number): AgeBucketResult {
  const [d7, d15, d30] = STALE_PICKUP_DAYS;
  if (days >= d30) {
    return {
      id: "30_plus",
      label: `${d30}+ dias`,
      tone: "red",
      reminderTone: "final",
    };
  }
  if (days >= d15) {
    return {
      id: "15_29",
      label: `${d15}–${d30 - 1} dias`,
      tone: "amber",
      reminderTone: "firm",
    };
  }
  if (days >= d7) {
    return {
      id: "7_14",
      label: `${d7}–${d15 - 1} dias`,
      tone: "cyan",
      reminderTone: "friendly",
    };
  }
  return {
    id: "recent",
    label: `Até ${d7 - 1} dias`,
    tone: "emerald",
    reminderTone: null,
  };
}

export function formatAge(
  from: Date | string | null | undefined,
  to: Date | string = new Date(),
): string {
  const start = toValidDate(from);
  const end = toValidDate(to);
  if (!start || !end) return "—";

  const diffMinutes = Math.max(0, Math.floor((end.getTime() - start.getTime()) / 60000));
  if (diffMinutes < 1) return "agora";
  if (diffMinutes < 60) return `${diffMinutes} min`;

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours}h`;

  const diffDays = Math.floor(diffHours / 24);
  return diffDays === 1 ? "1 dia" : `${diffDays} dias`;
}

export type FunnelInputRow = {
  status_code: string | null;
  status_entered_at: string | null;
  delivered_at: string | null;
};

export type FunnelSegment = {
  id: FunnelGroupId;
  label: string;
  tone: FunnelTone;
  count: number;
  avgDaysInStage: number;
  score: number;
  isBottleneck: boolean;
  widthPercent: number;
};

export type ComputedFunnel = {
  segments: FunnelSegment[];
  totalCount: number;
  openCount: number;
  delivered30dCount: number;
  bottleneckId: FunnelGroupId | null;
};

export function computeFunnel(
  rows: ReadonlyArray<FunnelInputRow>,
  now: Date = new Date(),
): ComputedFunnel {
  const counts = new Map<FunnelGroupId, number>();
  const daysSum = new Map<FunnelGroupId, number>();

  for (const group of FUNNEL_GROUPS) {
    counts.set(group.id, 0);
    daysSum.set(group.id, 0);
  }
  counts.set(OTHER_FUNNEL_GROUP.id, 0);
  daysSum.set(OTHER_FUNNEL_GROUP.id, 0);

  let openCount = 0;
  let delivered30dCount = 0;

  for (const row of rows) {
    const group = groupOfStatus(row.status_code);
    if (!group) continue;

    if (isDeliveredStatus(row.status_code)) {
      const deliveredDate = toValidDate(row.delivered_at);
      if (!deliveredDate) continue;
      const daysSinceDelivered = daysBetween(deliveredDate, now);
      if (daysSinceDelivered < 0 || daysSinceDelivered > 30) continue;
      delivered30dCount += 1;
    } else {
      openCount += 1;
    }

    counts.set(group.id, (counts.get(group.id) ?? 0) + 1);
    const entered = toValidDate(row.status_entered_at);
    const stageDays = entered ? Math.max(0, daysBetween(entered, now)) : 0;
    daysSum.set(group.id, (daysSum.get(group.id) ?? 0) + stageDays);
  }

  const activeGroups = [
    ...FUNNEL_GROUPS,
    ...((counts.get(OTHER_FUNNEL_GROUP.id) ?? 0) > 0 ? [OTHER_FUNNEL_GROUP] : []),
  ];

  const eligibleSet = new Set<FunnelGroupId>(BOTTLENECK_ELIGIBLE_GROUP_IDS);
  let bottleneckId: FunnelGroupId | null = null;
  let bestScore = 0;

  const rawSegments = activeGroups.map((group) => {
    const count = counts.get(group.id) ?? 0;
    const totalDays = daysSum.get(group.id) ?? 0;
    const avgDaysInStage = count > 0 ? totalDays / count : 0;
    const score = count * avgDaysInStage;

    if (eligibleSet.has(group.id) && count > 0 && score > bestScore) {
      bestScore = score;
      bottleneckId = group.id;
    }

    return {
      id: group.id,
      label: group.label,
      tone: group.tone,
      count,
      avgDaysInStage,
      score,
    };
  });

  const totalCount = openCount + delivered30dCount;
  const minWidth = 8;
  const remainingWidth = Math.max(0, 100 - minWidth * rawSegments.length);

  const segments: FunnelSegment[] = rawSegments.map((seg) => ({
    ...seg,
    isBottleneck: seg.id === bottleneckId,
    widthPercent:
      totalCount > 0
        ? minWidth + remainingWidth * (seg.count / totalCount)
        : 100 / Math.max(1, rawSegments.length),
  }));

  return {
    segments,
    totalCount,
    openCount,
    delivered30dCount,
    bottleneckId,
  };
}

export type StalePickupInputRow = {
  ready_at?: string | null;
  status_entered_at?: string | null;
  created_at?: string | null;
  total?: number | string | null;
  advance_amount?: number | string | null;
};

export type StalePickupBuckets = {
  recent: number;
  "7_14": number;
  "15_29": number;
  "30_plus": number;
  totalCount: number;
  receivableTotal: number;
};

export function bucketStalePickups(
  rows: ReadonlyArray<StalePickupInputRow>,
  now: Date = new Date(),
): StalePickupBuckets {
  const buckets: StalePickupBuckets = {
    recent: 0,
    "7_14": 0,
    "15_29": 0,
    "30_plus": 0,
    totalCount: 0,
    receivableTotal: 0,
  };

  for (const row of rows) {
    const refDate = row.ready_at ?? row.status_entered_at ?? row.created_at;
    const days = refDate ? Math.max(0, daysBetween(refDate, now)) : 0;
    const bucket = ageBucket(days);
    buckets[bucket.id] += 1;
    buckets.totalCount += 1;

    const remaining = Math.max(0, Number(row.total ?? 0) - Number(row.advance_amount ?? 0));
    buckets.receivableTotal += remaining;
  }

  return buckets;
}

export type QuoteAgeBucket = {
  id: "48_72h" | "3_7d" | "over_7d";
  label: string;
  tone: "amber" | "orange" | "red";
};

export function bucketQuoteAge(hours: number): QuoteAgeBucket | null {
  if (!Number.isFinite(hours) || hours < QUOTE_STALE_HOURS) return null;
  if (hours < 72) {
    return { id: "48_72h", label: "48–72h", tone: "amber" };
  }
  if (hours <= 168) {
    return { id: "3_7d", label: "3–7d", tone: "orange" };
  }
  return { id: "over_7d", label: ">7d", tone: "red" };
}

export function getTodayDateStringSP(date: Date = new Date()): string {
  const { year, month, day } = getSPParts(date);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function startOfIsoWeekSP(date: Date | string = new Date()): Date {
  const valid = toValidDate(date) ?? new Date();
  const { year, month, day } = getSPParts(valid);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const isoDay = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() - (isoDay - 1));
  return zonedSPToUtc(
    utc.getUTCFullYear(),
    utc.getUTCMonth() + 1,
    utc.getUTCDate(),
    0,
    0,
    0,
    0,
  );
}

export function getIsoWeekInfoSP(date: Date | string): { key: string; label: string } {
  const valid = toValidDate(date) ?? new Date();
  const { year, month, day } = getSPParts(valid);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const isoDay = utc.getUTCDay() || 7;
  utc.setUTCDate(utc.getUTCDate() + 4 - isoDay);
  const isoYear = utc.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const weekNo = Math.ceil(((utc.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  const padded = String(weekNo).padStart(2, "0");
  return {
    key: `${isoYear}-W${padded}`,
    label: `Sem ${padded}`,
  };
}

export function formatDurationDH(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return "—";
  const roundedHours = Math.max(0, Math.round(hours));
  const days = Math.floor(roundedHours / 24);
  const remHours = roundedHours % 24;
  if (days === 0) return `${remHours}h`;
  return `${days}d ${remHours}h`;
}

export type SlaInputRow = {
  created_at: string | null;
  ready_at: string | null;
  delivered_at: string | null;
  estimated_delivery_at: string | null;
};

export type SlaSparklinePoint = {
  label: string;
  year: number;
  month: number;
  onTimePct: number | null;
  deliveredWithDeadline: number;
};

export type ComputedSla = {
  avgRepairHours: number | null;
  prevAvgRepairHours: number | null;
  repairHoursDelta: number | null;
  readyCountCurrent: number;
  onTimePct: number | null;
  prevOnTimePct: number | null;
  onTimeDeltaPp: number | null;
  deliveredWithDeadlineCount: number;
  deliveredWithoutDeadlineCount: number;
  sparkline: SlaSparklinePoint[];
};

function inRange(date: Date | null, start: Date, end: Date): boolean {
  if (!date) return false;
  const t = date.getTime();
  return t >= start.getTime() && t <= end.getTime();
}

const MONTH_ABBR = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"] as const;

export function computeSla(
  rows: ReadonlyArray<SlaInputRow>,
  reference: Date | { start: Date; end: Date } = new Date(),
): ComputedSla {
  const currentRange =
    reference instanceof Date
      ? monthRangeSP(0, reference)
      : {
          start: reference.start,
          end: reference.end,
        };
  const prevRange = monthRangeSP(-1, currentRange.start);

  const calcWindow = (start: Date, end: Date) => {
    let repairSum = 0;
    let repairCount = 0;
    let withDeadline = 0;
    let onTime = 0;
    let withoutDeadline = 0;

    for (const row of rows) {
      const created = toValidDate(row.created_at);
      const ready = toValidDate(row.ready_at);
      if (created && inRange(ready, start, end)) {
        repairSum += Math.max(0, hoursBetween(created, ready!));
        repairCount += 1;
      }

      const delivered = toValidDate(row.delivered_at);
      if (inRange(delivered, start, end)) {
        const due = toValidDate(row.estimated_delivery_at);
        if (!due) {
          withoutDeadline += 1;
        } else {
          withDeadline += 1;
          if (delivered!.getTime() <= due.getTime()) {
            onTime += 1;
          }
        }
      }
    }

    return {
      avgRepairHours: repairCount > 0 ? repairSum / repairCount : null,
      readyCount: repairCount,
      onTimePct: withDeadline > 0 ? (onTime / withDeadline) * 100 : null,
      deliveredWithDeadline: withDeadline,
      deliveredWithoutDeadline: withoutDeadline,
    };
  };

  const curr = calcWindow(currentRange.start, currentRange.end);
  const prev = calcWindow(prevRange.start, prevRange.end);

  const sparkline: SlaSparklinePoint[] = [];
  for (let offset = -5; offset <= 0; offset += 1) {
    const r = monthRangeSP(offset, currentRange.start);
    const stats = calcWindow(r.start, r.end);
    sparkline.push({
      label: `${MONTH_ABBR[r.month - 1] ?? ""}/${String(r.year).slice(-2)}`,
      year: r.year,
      month: r.month,
      onTimePct: stats.onTimePct,
      deliveredWithDeadline: stats.deliveredWithDeadline,
    });
  }

  return {
    avgRepairHours: curr.avgRepairHours,
    prevAvgRepairHours: prev.avgRepairHours,
    repairHoursDelta:
      curr.avgRepairHours !== null && prev.avgRepairHours !== null
        ? curr.avgRepairHours - prev.avgRepairHours
        : null,
    readyCountCurrent: curr.readyCount,
    onTimePct: curr.onTimePct,
    prevOnTimePct: prev.onTimePct,
    onTimeDeltaPp:
      curr.onTimePct !== null && prev.onTimePct !== null
        ? curr.onTimePct - prev.onTimePct
        : null,
    deliveredWithDeadlineCount: curr.deliveredWithDeadline,
    deliveredWithoutDeadlineCount: curr.deliveredWithoutDeadline,
    sparkline,
  };
}

export type TechLoadInputRow = {
  assigned_technician_id: string | null;
  status_code: string | null;
  estimated_delivery_at: string | null;
  delivered_at: string | null;
};

export type TechProfile = {
  id: string;
  name: string;
};

export type TechLoadRow = {
  technicianId: string | null;
  name: string;
  open: number;
  late: number;
  waitingPartOrApproval: number;
  deliveredWeek: number;
  deliveredMonth: number;
  isOverloaded: boolean;
};

export type ComputedTechLoad = {
  rows: TechLoadRow[];
  totalOpen: number;
  maxOpen: number;
  avgOpen: number;
};

const WAITING_SET = new Set<string>([
  ...PARTS_WAITING_STATUS_CODES,
  ...QUOTE_PENDING_STATUS_CODES,
]);

export function computeTechLoad(
  rows: ReadonlyArray<TechLoadInputRow>,
  profiles: ReadonlyArray<TechProfile>,
  now: Date = new Date(),
): ComputedTechLoad {
  const weekStart = startOfIsoWeekSP(now);
  const weekEnd = endOfDaySP(now);
  const month = monthRangeSP(0, now);

  const nameById = new Map(profiles.map((p) => [p.id, p.name]));
  const statsMap = new Map<string, Omit<TechLoadRow, "isOverloaded">>();

  const ensureEntry = (techId: string | null) => {
    const key = techId ?? "none";
    let entry = statsMap.get(key);
    if (!entry) {
      entry = {
        technicianId: techId,
        name: techId ? (nameById.get(techId) ?? "Técnico") : "Sem técnico",
        open: 0,
        late: 0,
        waitingPartOrApproval: 0,
        deliveredWeek: 0,
        deliveredMonth: 0,
      };
      statsMap.set(key, entry);
    }
    return entry;
  };

  for (const row of rows) {
    const code = row.status_code;
    const open = isOpenStatus(code);
    const delivered = isDeliveredStatus(code);
    if (!open && !delivered) continue;

    const entry = ensureEntry(row.assigned_technician_id);

    if (open) {
      entry.open += 1;
      if (isLate(row.estimated_delivery_at, code, now)) {
        entry.late += 1;
      }
      if (code && WAITING_SET.has(code.trim().toUpperCase())) {
        entry.waitingPartOrApproval += 1;
      }
    } else if (delivered) {
      const deliveredDate = toValidDate(row.delivered_at);
      if (inRange(deliveredDate, weekStart, weekEnd)) {
        entry.deliveredWeek += 1;
      }
      if (inRange(deliveredDate, month.start, month.end)) {
        entry.deliveredMonth += 1;
      }
    }
  }

  const assignedEntries = Array.from(statsMap.values()).filter(
    (item) => item.technicianId !== null && (item.open > 0 || item.deliveredMonth > 0 || item.deliveredWeek > 0),
  );
  const assignedOpenTotal = assignedEntries.reduce((sum, item) => sum + item.open, 0);
  const avgOpen = assignedEntries.length > 0 ? assignedOpenTotal / assignedEntries.length : 0;

  const assignedRows: TechLoadRow[] = assignedEntries
    .map((item) => ({
      ...item,
      isOverloaded: avgOpen > 0 && item.open > avgOpen * TECH_OVERLOAD_FACTOR && item.open >= 5,
    }))
    .sort((a, b) => b.open - a.open || b.late - a.late || a.name.localeCompare(b.name, "pt-BR"));

  const unassigned = statsMap.get("none");
  const finalRows: TechLoadRow[] =
    unassigned && unassigned.open > 0
      ? [...assignedRows, { ...unassigned, isOverloaded: false }]
      : assignedRows;

  const totalOpen = finalRows.reduce((sum, item) => sum + item.open, 0);
  const maxOpen = finalRows.reduce((max, item) => Math.max(max, item.open), 0);

  return {
    rows: finalRows,
    totalOpen,
    maxOpen,
    avgOpen,
  };
}

export type PickupClassification =
  | "overdue"
  | "today"
  | "tomorrow"
  | "upcoming"
  | "none";

export function classifyPickup(
  order: {
    pickup_scheduled_at?: Date | string | null;
    pickupScheduledAt?: Date | string | null;
    status_code?: string | null;
    statusCode?: string | null;
  },
  now: Date = new Date(),
): PickupClassification {
  const statusCode = order.status_code ?? order.statusCode;
  if (statusCode && !isOpenStatus(statusCode)) return "none";

  const scheduled = toValidDate(
    order.pickup_scheduled_at ?? order.pickupScheduledAt ?? null,
  );
  if (!scheduled) return "none";

  const schedMs = scheduled.getTime();
  if (schedMs < now.getTime()) return "overdue";

  const todayEnd = endOfDaySP(now).getTime();
  if (schedMs <= todayEnd) return "today";

  const tomorrowRef = new Date(endOfDaySP(now).getTime() + 1000);
  const tomorrowEnd = endOfDaySP(tomorrowRef).getTime();
  if (schedMs <= tomorrowEnd) return "tomorrow";

  return "upcoming";
}

export function formatHourSP(date: Date | string): string {
  const valid = toValidDate(date);
  if (!valid) return "—";
  const { hour, minute } = getSPParts(valid);
  if (minute === 0) return `${hour}h`;
  return `${hour}h${String(minute).padStart(2, "0")}`;
}

export function maskCustomerName(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "Cliente";
  if (parts.length === 1) return parts[0];
  const first = parts[0];
  const lastInitial = parts[parts.length - 1][0]?.toUpperCase();
  return lastInitial ? `${first} ${lastInitial}.` : first;
}

export type AlertSeverity = "red" | "amber" | "info";

export type AlertId =
  | "late"
  | "due_today"
  | "stale_pickup"
  | "quote_pending"
  | "awaiting_part_overdue"
  | "no_deadline";

export type DashboardAlert = {
  id: AlertId;
  severity: AlertSeverity;
  count: number;
  text: string;
  href: string;
};

export type AlertInputRow = {
  status_code: string | null;
  status_entered_at: string | null;
  approval_requested_at: string | null;
  ready_at: string | null;
  estimated_delivery_at: string | null;
};

const ALERT_SEVERITY_RANK: Record<AlertSeverity, number> = {
  red: 0,
  amber: 1,
  info: 2,
};

const ALERT_ORDER_RANK: Record<AlertId, number> = {
  late: 0,
  stale_pickup: 1,
  awaiting_part_overdue: 2,
  due_today: 3,
  quote_pending: 4,
  no_deadline: 5,
};

const PARTS_WAITING_ALERT_SET = new Set<string>(PARTS_WAITING_STATUS_CODES);
const QUOTE_PENDING_ALERT_SET = new Set<string>(QUOTE_PENDING_STATUS_CODES);

export function buildAlerts(
  rows: ReadonlyArray<AlertInputRow>,
  now: Date = new Date(),
): DashboardAlert[] {
  const [stale7,, stale30] = STALE_PICKUP_DAYS;
  const threeDaysFromNowMs = now.getTime() + 3 * 24 * 60 * 60 * 1000;

  let lateCount = 0;
  let dueTodayCount = 0;
  let stalePickupCount = 0;
  let hasCriticalStalePickup = false;
  let quotePendingCount = 0;
  let partNearDueCount = 0;
  let hasOverduePart = false;
  let noDeadlineCount = 0;

  for (const row of rows) {
    const code = row.status_code?.trim().toUpperCase();
    if (!code || !isOpenStatus(code)) continue;

    if (isLate(row.estimated_delivery_at, code, now)) {
      lateCount += 1;
    } else if (isDueToday(row.estimated_delivery_at, code, now)) {
      dueTodayCount += 1;
    }

    if (!toValidDate(row.estimated_delivery_at)) {
      noDeadlineCount += 1;
    }

    if (isReadyStatus(code)) {
      const ref = row.ready_at ?? row.status_entered_at;
      const days = ref ? daysBetween(ref, now) : 0;
      if (days >= stale7) {
        stalePickupCount += 1;
        if (days >= stale30) {
          hasCriticalStalePickup = true;
        }
      }
    }

    if (QUOTE_PENDING_ALERT_SET.has(code)) {
      const ref = row.approval_requested_at ?? row.status_entered_at;
      const hours = ref ? hoursBetween(ref, now) : 0;
      if (hours >= QUOTE_STALE_HOURS) {
        quotePendingCount += 1;
      }
    }

    if (PARTS_WAITING_ALERT_SET.has(code)) {
      const due = toValidDate(row.estimated_delivery_at);
      if (due && due.getTime() < threeDaysFromNowMs) {
        partNearDueCount += 1;
        if (due.getTime() < now.getTime()) {
          hasOverduePart = true;
        }
      }
    }
  }

  const alerts: DashboardAlert[] = [];

  if (lateCount > 0) {
    alerts.push({
      id: "late",
      severity: "red",
      count: lateCount,
      text: `${lateCount} O.S. ${lateCount === 1 ? "atrasada" : "atrasadas"}`,
      href: "/ordens-de-servico?view=list&filtro=late",
    });
  }

  if (stalePickupCount > 0) {
    alerts.push({
      id: "stale_pickup",
      severity: hasCriticalStalePickup ? "red" : "amber",
      count: stalePickupCount,
      text: `${stalePickupCount} ${stalePickupCount === 1 ? "aparelho pronto" : "aparelhos prontos"} há mais de ${stale7} dias`,
      href: "/ordens-de-servico?view=list&filtro=stale_pickup",
    });
  }

  if (partNearDueCount > 0) {
    alerts.push({
      id: "awaiting_part_overdue",
      severity: hasOverduePart ? "red" : "amber",
      count: partNearDueCount,
      text: `${partNearDueCount} O.S. aguardando peça com prazo próximo`,
      href: "/ordens-de-servico?view=list&grupo=aguardando_peca",
    });
  }

  if (dueTodayCount > 0) {
    alerts.push({
      id: "due_today",
      severity: "amber",
      count: dueTodayCount,
      text: `${dueTodayCount} O.S. ${dueTodayCount === 1 ? "vence" : "vencem"} hoje`,
      href: "/ordens-de-servico?view=list&filtro=due_today",
    });
  }

  if (quotePendingCount > 0) {
    alerts.push({
      id: "quote_pending",
      severity: "amber",
      count: quotePendingCount,
      text: `${quotePendingCount} ${quotePendingCount === 1 ? "orçamento sem resposta" : "orçamentos sem resposta"} há +${QUOTE_STALE_HOURS}h`,
      href: "/ordens-de-servico?view=list&filtro=quote_pending",
    });
  }

  if (noDeadlineCount > 0) {
    alerts.push({
      id: "no_deadline",
      severity: "info",
      count: noDeadlineCount,
      text: `${noDeadlineCount} O.S. em aberto sem prazo definido`,
      href: "/ordens-de-servico?view=list",
    });
  }

  return alerts.sort(
    (a, b) =>
      ALERT_SEVERITY_RANK[a.severity] - ALERT_SEVERITY_RANK[b.severity] ||
      ALERT_ORDER_RANK[a.id] - ALERT_ORDER_RANK[b.id],
  );
}

export function countCriticalAlerts(
  alerts: ReadonlyArray<DashboardAlert>,
): number {
  return alerts.reduce(
    (sum, alert) =>
      alert.severity === "red" || alert.severity === "amber"
        ? sum + alert.count
        : sum,
    0,
  );
}

export type TriageInputRow = {
  assigned_technician_id: string | null;
  estimated_delivery_at: string | null;
  status_code: string | null;
};

export type TriageSummary = {
  totalOpen: number;
  withoutTechnician: number;
  withoutDeadline: number;
  missingBoth: number;
};

/** Resume quantas O.S. abertas ainda estão sem técnico atribuído ou sem prazo prometido. */
export function computeTriageSummary(
  rows: ReadonlyArray<TriageInputRow>,
): TriageSummary {
  let totalOpen = 0;
  let withoutTechnician = 0;
  let withoutDeadline = 0;
  let missingBoth = 0;

  for (const row of rows) {
    if (!isOpenStatus(row.status_code)) continue;
    totalOpen += 1;
    const missingTech = !row.assigned_technician_id;
    const missingDue = !toValidDate(row.estimated_delivery_at);
    if (missingTech) withoutTechnician += 1;
    if (missingDue) withoutDeadline += 1;
    if (missingTech && missingDue) missingBoth += 1;
  }

  return {
    totalOpen,
    withoutTechnician,
    withoutDeadline,
    missingBoth,
  };
}

export type StuckBenchInputRow = {
  status_code: string | null;
  status_entered_at: string | null;
  created_at: string | null;
};

export type StuckBenchItem<T extends StuckBenchInputRow> = T & {
  daysStuck: number;
  groupId: FunnelGroupId;
  groupLabel: string;
  groupTone: FunnelTone;
};

const BENCH_STUCK_GROUP_SET = new Set<FunnelGroupId>(BENCH_STUCK_GROUP_IDS);

/** Filtra O.S. abertas paradas há pelo menos `minDays` dias nas etapas de bancada. */
export function selectStuckBenchOrders<T extends StuckBenchInputRow>(
  rows: ReadonlyArray<T>,
  now: Date = new Date(),
  minDays: number = BENCH_STUCK_DAYS,
): { totalCount: number; items: StuckBenchItem<T>[] } {
  const items: StuckBenchItem<T>[] = [];

  for (const row of rows) {
    if (!isOpenStatus(row.status_code)) continue;
    const group = groupOfStatus(row.status_code);
    if (!group || !BENCH_STUCK_GROUP_SET.has(group.id)) continue;

    const enteredAt = row.status_entered_at ?? row.created_at;
    if (!enteredAt) continue;

    const daysStuck = Math.max(0, Math.floor(daysBetween(enteredAt, now)));
    if (daysStuck < minDays) continue;

    items.push({
      ...row,
      daysStuck,
      groupId: group.id,
      groupLabel: group.label,
      groupTone: group.tone,
    });
  }

  items.sort((a, b) => b.daysStuck - a.daysStuck);
  return { totalCount: items.length, items };
}

export type PriorityOrderInputRow = {
  status_code: string | null;
  is_warranty: boolean | null;
  status_entered_at: string | null;
  created_at: string | null;
};

export type PriorityOrderItem<T extends PriorityOrderInputRow> = T & {
  kind: "warranty" | "reopened";
  daysInStage: number;
};

const PRIORITY_STATUS_SET = new Set<string>(PRIORITY_STATUS_CODES);
const REOPENED_STATUS_SET = new Set<string>(REOPENED_STATUS_CODES);

/** Seleciona O.S. abertas de garantia ou reabertas, ordenadas das mais antigas às mais recentes. */
export function selectPriorityOrders<T extends PriorityOrderInputRow>(
  rows: ReadonlyArray<T>,
  now: Date = new Date(),
): {
  totalCount: number;
  warrantyCount: number;
  reopenedCount: number;
  items: PriorityOrderItem<T>[];
} {
  const entries: Array<{ item: PriorityOrderItem<T>; sortAt: number }> = [];
  let warrantyCount = 0;
  let reopenedCount = 0;

  for (const row of rows) {
    if (!isOpenStatus(row.status_code)) continue;
    const normalized = row.status_code?.trim().toUpperCase() ?? "";
    const isPriorityStatus = PRIORITY_STATUS_SET.has(normalized);
    if (!row.is_warranty && !isPriorityStatus) continue;

    const kind: "warranty" | "reopened" = REOPENED_STATUS_SET.has(normalized)
      ? "reopened"
      : "warranty";
    if (kind === "reopened") reopenedCount += 1;
    else warrantyCount += 1;

    const refDate = row.status_entered_at ?? row.created_at ?? now.toISOString();
    const refParsed = toValidDate(refDate);
    const daysInStage = Math.max(0, Math.floor(daysBetween(refDate, now)));

    entries.push({
      item: {
        ...row,
        kind,
        daysInStage,
      },
      sortAt: refParsed?.getTime() ?? now.getTime(),
    });
  }

  entries.sort((a, b) => a.sortAt - b.sortAt);
  return {
    totalCount: entries.length,
    warrantyCount,
    reopenedCount,
    items: entries.map((entry) => entry.item),
  };
}

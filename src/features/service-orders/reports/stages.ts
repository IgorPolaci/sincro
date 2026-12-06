import {
  BOTTLENECK_ELIGIBLE_GROUP_IDS,
  FUNNEL_GROUPS,
  OTHER_FUNNEL_GROUP,
  groupOfStatus,
  isDeliveredStatus,
  type FunnelGroupId,
  type FunnelTone,
} from "@/features/service-orders/dashboard-config";

export type StageDurationRow = {
  service_order_id: string;
  status_id: string;
  status_code: string;
  assigned_technician_id: string | null;
  entered_at: string;
  left_at: string | null;
  seconds: number;
};

export type StageSummaryRow = {
  id: FunnelGroupId;
  label: string;
  tone: FunnelTone;
  passages: number;
  openPassages: number;
  avgHours: number;
  medianHours: number;
  p90Hours: number;
  isBottleneck: boolean;
};

export type ComputedStages = {
  stages: StageSummaryRow[];
  totalPassages: number;
  totalOpenPassages: number;
  sumAvgHours: number;
  bottleneckId: FunnelGroupId | null;
};

function percentileSorted(sorted: ReadonlyArray<number>, p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(p * sorted.length) - 1),
  );
  return sorted[idx];
}

export function summarizeStages(
  rows: ReadonlyArray<StageDurationRow>,
): ComputedStages {
  const buckets = new Map<
    FunnelGroupId,
    { hours: number[]; openPassages: number }
  >();

  for (const group of FUNNEL_GROUPS) {
    if (!group.codes.some((c) => isDeliveredStatus(c))) {
      buckets.set(group.id, { hours: [], openPassages: 0 });
    }
  }
  buckets.set(OTHER_FUNNEL_GROUP.id, { hours: [], openPassages: 0 });

  for (const row of rows) {
    if (isDeliveredStatus(row.status_code)) continue;
    const group = groupOfStatus(row.status_code);
    if (!group) continue;

    let bucket = buckets.get(group.id);
    if (!bucket) {
      bucket = { hours: [], openPassages: 0 };
      buckets.set(group.id, bucket);
    }

    const hrs = Math.max(0, Number(row.seconds ?? 0)) / 3600;
    bucket.hours.push(hrs);
    if (row.left_at === null) {
      bucket.openPassages += 1;
    }
  }

  const activeGroups = [
    ...FUNNEL_GROUPS.filter((g) => !g.codes.some((c) => isDeliveredStatus(c))),
    ...((buckets.get(OTHER_FUNNEL_GROUP.id)?.hours.length ?? 0) > 0
      ? [OTHER_FUNNEL_GROUP]
      : []),
  ];

  const eligibleSet = new Set<FunnelGroupId>(BOTTLENECK_ELIGIBLE_GROUP_IDS);
  let bottleneckId: FunnelGroupId | null = null;
  let maxAvg = 0;

  const rawSummaries = activeGroups.map((group) => {
    const entry = buckets.get(group.id) ?? { hours: [], openPassages: 0 };
    const sorted = [...entry.hours].sort((a, b) => a - b);
    const passages = sorted.length;
    const avgHours =
      passages > 0
        ? sorted.reduce((sum, val) => sum + val, 0) / passages
        : 0;
    const medianHours =
      passages === 0
        ? 0
        : passages % 2 === 1
          ? sorted[(passages - 1) / 2]
          : (sorted[passages / 2 - 1] + sorted[passages / 2]) / 2;
    const p90Hours = percentileSorted(sorted, 0.9);

    if (eligibleSet.has(group.id) && passages > 0 && avgHours > maxAvg) {
      maxAvg = avgHours;
      bottleneckId = group.id;
    }

    return {
      id: group.id,
      label: group.label,
      tone: group.tone,
      passages,
      openPassages: entry.openPassages,
      avgHours,
      medianHours,
      p90Hours,
    };
  });

  const stages: StageSummaryRow[] = rawSummaries.map((stage) => ({
    ...stage,
    isBottleneck: stage.id === bottleneckId,
  }));

  const totalPassages = stages.reduce((sum, s) => sum + s.passages, 0);
  const totalOpenPassages = stages.reduce((sum, s) => sum + s.openPassages, 0);
  const sumAvgHours = stages.reduce((sum, s) => sum + s.avgHours, 0);

  return {
    stages,
    totalPassages,
    totalOpenPassages,
    sumAvgHours,
    bottleneckId,
  };
}

export type SlowestStagePassage = {
  serviceOrderId: string;
  statusCode: string;
  enteredAt: string;
  leftAt: string | null;
  hours: number;
};

export function getSlowestInStage(
  rows: ReadonlyArray<StageDurationRow>,
  groupId: FunnelGroupId,
  limit = 10,
): SlowestStagePassage[] {
  return rows
    .filter((row) => groupOfStatus(row.status_code)?.id === groupId)
    .map((row) => ({
      serviceOrderId: row.service_order_id,
      statusCode: row.status_code,
      enteredAt: row.entered_at,
      leftAt: row.left_at,
      hours: Math.max(0, Number(row.seconds ?? 0)) / 3600,
    }))
    .sort((a, b) => b.hours - a.hours)
    .slice(0, limit);
}

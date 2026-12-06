import { QUOTE_VALUE_BUCKETS } from "@/features/service-orders/dashboard-config";
import { hoursBetween } from "@/features/service-orders/dashboard-utils";

export type QuoteConversionInputRow = {
  id: string;
  number: string;
  assigned_technician_id: string | null;
  technician_name?: string | null;
  approval_requested_at: string | null;
  approved_at: string | null;
  cancelled_at: string | null;
  cancellation_reason: string | null;
  total: number | string | null;
};

export type QuoteOutcome = "approved" | "refused" | "pending";

export type RefusalReasonRank = {
  reason: string;
  count: number;
  pct: number;
};

export type QuoteTechRow = {
  technicianId: string | null;
  name: string;
  sent: number;
  approved: number;
  refused: number;
  pending: number;
  conversionRatePct: number | null;
};

export type QuoteBucketRow = {
  id: string;
  label: string;
  sent: number;
  approved: number;
  refused: number;
  pending: number;
  conversionRatePct: number | null;
};

export type ComputedQuoteConversion = {
  sent: number;
  approved: number;
  refused: number;
  pending: number;
  conversionRatePct: number | null;
  refusalRatePct: number | null;
  avgDecisionHours: number | null;
  avgApprovedTicket: number | null;
  avgRefusedTicket: number | null;
  lostRevenueTotal: number;
  refusalReasons: RefusalReasonRank[];
  byTechnician: QuoteTechRow[];
  byValueBucket: QuoteBucketRow[];
};

export function parseRefusalReason(reason: string | null | undefined): string {
  const trimmed = reason?.trim();
  if (!trimmed) return "Não informado";

  const withoutPrefix = trimmed.replace(/^recusa:\s*/i, "").trim();
  if (!withoutPrefix) return "Não informado";

  const primary = withoutPrefix.split(/\s+—\s+/)[0]?.trim();
  return primary || "Não informado";
}

function resolveValueBucket(amount: number) {
  for (const bucket of QUOTE_VALUE_BUCKETS) {
    if (bucket.max === null) {
      if (amount >= bucket.min) return bucket;
    } else if (bucket.min === 0) {
      if (amount <= bucket.max) return bucket;
    } else if (amount > bucket.min && amount <= bucket.max) {
      return bucket;
    }
  }
  return QUOTE_VALUE_BUCKETS[0];
}

export function computeQuoteConversion(
  rows: ReadonlyArray<QuoteConversionInputRow>,
  range: { start: Date; end: Date },
): ComputedQuoteConversion {
  const startMs = range.start.getTime();
  const endMs = range.end.getTime();

  const deduped = new Map<string, QuoteConversionInputRow>();
  for (const row of rows) {
    if (!deduped.has(row.id)) {
      deduped.set(row.id, row);
    }
  }

  let sent = 0;
  let approved = 0;
  let refused = 0;
  let pending = 0;
  let decisionHoursSum = 0;
  let decisionCount = 0;
  let approvedTotalSum = 0;
  let refusedTotalSum = 0;

  const reasonCounts = new Map<string, number>();
  const techMap = new Map<
    string,
    {
      technicianId: string | null;
      name: string;
      sent: number;
      approved: number;
      refused: number;
      pending: number;
    }
  >();
  const bucketMap = new Map<
    string,
    {
      id: string;
      label: string;
      sent: number;
      approved: number;
      refused: number;
      pending: number;
    }
  >();

  for (const bucket of QUOTE_VALUE_BUCKETS) {
    bucketMap.set(bucket.id, {
      id: bucket.id,
      label: bucket.label,
      sent: 0,
      approved: 0,
      refused: 0,
      pending: 0,
    });
  }

  for (const row of deduped.values()) {
    if (!row.approval_requested_at) continue;
    const reqDate = new Date(row.approval_requested_at);
    const reqMs = reqDate.getTime();
    if (Number.isNaN(reqMs) || reqMs < startMs || reqMs > endMs) continue;

    sent += 1;
    const total = Math.max(0, Number(row.total ?? 0));

    const approvedDate = row.approved_at ? new Date(row.approved_at) : null;
    const isApproved =
      approvedDate !== null &&
      !Number.isNaN(approvedDate.getTime()) &&
      approvedDate.getTime() >= reqMs;

    const cancelledDate = row.cancelled_at ? new Date(row.cancelled_at) : null;
    const isRefused =
      !isApproved &&
      cancelledDate !== null &&
      !Number.isNaN(cancelledDate.getTime()) &&
      cancelledDate.getTime() >= reqMs;

    const outcome: QuoteOutcome = isApproved
      ? "approved"
      : isRefused
        ? "refused"
        : "pending";

    if (outcome === "approved" && approvedDate) {
      approved += 1;
      approvedTotalSum += total;
      decisionHoursSum += Math.max(0, hoursBetween(reqDate, approvedDate));
      decisionCount += 1;
    } else if (outcome === "refused" && cancelledDate) {
      refused += 1;
      refusedTotalSum += total;
      decisionHoursSum += Math.max(0, hoursBetween(reqDate, cancelledDate));
      decisionCount += 1;

      const reason = parseRefusalReason(row.cancellation_reason);
      reasonCounts.set(reason, (reasonCounts.get(reason) ?? 0) + 1);
    } else {
      pending += 1;
    }

    const techKey = row.assigned_technician_id ?? "none";
    let techEntry = techMap.get(techKey);
    if (!techEntry) {
      techEntry = {
        technicianId: row.assigned_technician_id,
        name: row.assigned_technician_id
          ? (row.technician_name?.trim() || "Técnico")
          : "Sem técnico",
        sent: 0,
        approved: 0,
        refused: 0,
        pending: 0,
      };
      techMap.set(techKey, techEntry);
    }
    techEntry.sent += 1;
    techEntry[outcome] += 1;

    const bucketDef = resolveValueBucket(total);
    const bucketEntry = bucketMap.get(bucketDef.id)!;
    bucketEntry.sent += 1;
    bucketEntry[outcome] += 1;
  }

  const refusalReasons: RefusalReasonRank[] = Array.from(reasonCounts.entries())
    .map(([reason, count]) => ({
      reason,
      count,
      pct: refused > 0 ? (count / refused) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason, "pt-BR"));

  const byTechnician: QuoteTechRow[] = Array.from(techMap.values())
    .map((entry) => ({
      ...entry,
      conversionRatePct: entry.sent > 0 ? (entry.approved / entry.sent) * 100 : null,
    }))
    .sort((a, b) => b.sent - a.sent || a.name.localeCompare(b.name, "pt-BR"));

  const byValueBucket: QuoteBucketRow[] = Array.from(bucketMap.values()).map(
    (entry) => ({
      ...entry,
      conversionRatePct: entry.sent > 0 ? (entry.approved / entry.sent) * 100 : null,
    }),
  );

  return {
    sent,
    approved,
    refused,
    pending,
    conversionRatePct: sent > 0 ? (approved / sent) * 100 : null,
    refusalRatePct: sent > 0 ? (refused / sent) * 100 : null,
    avgDecisionHours: decisionCount > 0 ? decisionHoursSum / decisionCount : null,
    avgApprovedTicket: approved > 0 ? approvedTotalSum / approved : null,
    avgRefusedTicket: refused > 0 ? refusedTotalSum / refused : null,
    lostRevenueTotal: refusedTotalSum,
    refusalReasons,
    byTechnician,
    byValueBucket,
  };
}

import {
  CANCELLED_STATUS_CODES,
  PARTS_COVERAGE_HIGH_WEEKS,
  PARTS_COVERAGE_LOW_WEEKS,
  classifyDefect,
} from "@/features/service-orders/dashboard-config";

export type RankedEntry = {
  key: string;
  label: string;
  count: number;
  pct: number;
};

export function rankBy<T>(
  items: ReadonlyArray<T>,
  getKey: (item: T) => string | null | undefined,
  getLabel?: (item: T, key: string) => string,
  limit = 15,
): RankedEntry[] {
  const counts = new Map<string, { label: string; count: number }>();
  let total = 0;

  for (const item of items) {
    const rawKey = getKey(item);
    const key = rawKey?.trim();
    if (!key) continue;
    total += 1;

    const existing = counts.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(key, {
        label: getLabel ? getLabel(item, key) : key,
        count: 1,
      });
    }
  }

  return Array.from(counts.entries())
    .map(([key, value]) => ({
      key,
      label: value.label,
      count: value.count,
      pct: total > 0 ? (value.count / total) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"))
    .slice(0, limit);
}

export function normalizeTextKey(raw: string | null | undefined): string {
  return (raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("pt-BR");
}

export function normalizeModelKey(
  brandName: string | null | undefined,
  modelName: string | null | undefined,
  fallbackEquipment?: string | null,
): { key: string; label: string } {
  const cleanBrand = (brandName ?? "").replace(/\s+/g, " ").trim();
  const cleanModel = (modelName ?? "").replace(/\s+/g, " ").trim();
  const combined =
    cleanBrand && cleanModel
      ? normalizeTextKey(cleanModel).startsWith(normalizeTextKey(cleanBrand))
        ? cleanModel
        : `${cleanBrand} ${cleanModel}`
      : cleanModel || cleanBrand || (fallbackEquipment ?? "").replace(/\s+/g, " ").trim();

  const key = normalizeTextKey(combined) || "nao-informado";
  return {
    key,
    label: combined || "Não informado",
  };
}

export function coverageWeeks(
  currentStock: number,
  weeklyAvgUsage: number,
): number | null {
  if (!Number.isFinite(weeklyAvgUsage) || weeklyAvgUsage <= 0) return null;
  if (!Number.isFinite(currentStock) || currentStock <= 0) return 0;
  return currentStock / weeklyAvgUsage;
}

export type CoverageBadgeStatus = "repor" | "excesso" | "ok" | "neutral";

export function getCoverageStatus(weeks: number | null): CoverageBadgeStatus {
  if (weeks === null) return "neutral";
  if (weeks < PARTS_COVERAGE_LOW_WEEKS) return "repor";
  if (weeks > PARTS_COVERAGE_HIGH_WEEKS) return "excesso";
  return "ok";
}

export type DefectOrderInput = {
  id: string;
  reported_defect: string;
  brand_name: string | null;
  model_name: string | null;
  equipment_name: string;
  equipment_type_name?: string | null;
  status_code: string;
};

export type UsedPartInput = {
  product_id: string;
  product_name: string;
  sku: string;
  quantity: number | string;
};

export type ModelDefectCrossRow = {
  modelKey: string;
  modelLabel: string;
  modelCount: number;
  topDefectLabel: string;
  topDefectCount: number;
  topDefectPct: number;
};

export type PartUsageRow = {
  productId: string;
  productName: string;
  sku: string;
  quantityUsed: number;
  weeklyAvg: number;
  currentStock: number;
  coverageWeeks: number | null;
  status: CoverageBadgeStatus;
};

export type ComputedDefectsReport = {
  totalOrders: number;
  topDefects: RankedEntry[];
  topModels: RankedEntry[];
  topEquipmentTypes: RankedEntry[];
  modelDefectCross: ModelDefectCrossRow[];
  partsUsage: PartUsageRow[];
};

const CANCELLED_SET = new Set<string>(CANCELLED_STATUS_CODES);

export function buildDefectsReport(params: {
  orders: ReadonlyArray<DefectOrderInput>;
  parts: ReadonlyArray<UsedPartInput>;
  inventoryByProductId: ReadonlyMap<string, number>;
  periodWeeks: number;
}): ComputedDefectsReport {
  const validOrders = params.orders.filter(
    (o) => !CANCELLED_SET.has(o.status_code.trim().toUpperCase()),
  );
  const safeWeeks = Math.max(1 / 7, params.periodWeeks);

  const enriched = validOrders.map((order) => {
    const defect = classifyDefect(order.reported_defect);
    const model = normalizeModelKey(
      order.brand_name,
      order.model_name,
      order.equipment_name,
    );
    const equipTypeRaw =
      order.equipment_type_name?.trim() || order.equipment_name.trim() || "Não informado";
    return {
      order,
      defect,
      model,
      equipTypeKey: normalizeTextKey(equipTypeRaw) || "nao-informado",
      equipTypeLabel: equipTypeRaw,
    };
  });

  const topDefects = rankBy(
    enriched,
    (item) => item.defect.id,
    (item) => item.defect.label,
    15,
  );
  const topModels = rankBy(
    enriched,
    (item) => item.model.key,
    (item) => item.model.label,
    15,
  );
  const topEquipmentTypes = rankBy(
    enriched,
    (item) => item.equipTypeKey,
    (item) => item.equipTypeLabel,
    15,
  );

  const modelDefectCross: ModelDefectCrossRow[] = topModels
    .slice(0, 5)
    .map((modelRank) => {
      const modelOrders = enriched.filter((e) => e.model.key === modelRank.key);
      const defectRank = rankBy(
        modelOrders,
        (e) => e.defect.id,
        (e) => e.defect.label,
        1,
      )[0];
      return {
        modelKey: modelRank.key,
        modelLabel: modelRank.label,
        modelCount: modelRank.count,
        topDefectLabel: defectRank?.label ?? "Outros",
        topDefectCount: defectRank?.count ?? 0,
        topDefectPct: defectRank?.pct ?? 0,
      };
    });

  const partAgg = new Map<
    string,
    { productId: string; productName: string; sku: string; quantityUsed: number }
  >();

  for (const part of params.parts) {
    const qty = Math.max(0, Number(part.quantity ?? 0));
    if (qty <= 0) continue;
    const existing = partAgg.get(part.product_id);
    if (existing) {
      existing.quantityUsed += qty;
    } else {
      partAgg.set(part.product_id, {
        productId: part.product_id,
        productName: part.product_name,
        sku: part.sku,
        quantityUsed: qty,
      });
    }
  }

  const partsUsage: PartUsageRow[] = Array.from(partAgg.values())
    .map((p) => {
      const weeklyAvg = p.quantityUsed / safeWeeks;
      const currentStock = Math.max(
        0,
        Number(params.inventoryByProductId.get(p.productId) ?? 0),
      );
      const weeks = coverageWeeks(currentStock, weeklyAvg);
      return {
        ...p,
        weeklyAvg,
        currentStock,
        coverageWeeks: weeks,
        status: getCoverageStatus(weeks),
      };
    })
    .sort((a, b) => b.quantityUsed - a.quantityUsed || a.productName.localeCompare(b.productName, "pt-BR"));

  return {
    totalOrders: validOrders.length,
    topDefects,
    topModels,
    topEquipmentTypes,
    modelDefectCross,
    partsUsage,
  };
}

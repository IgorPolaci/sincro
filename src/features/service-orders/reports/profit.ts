import { getIsoWeekInfoSP } from "@/features/service-orders/dashboard-utils";

export type ProfitInputRow = {
  service_order_id: string;
  number: string;
  customer_name: string;
  equipment_name: string;
  equipment_type_name: string;
  assigned_technician_id: string | null;
  technician_name: string;
  delivered_at: string;
  revenue: number | string;
  parts_cost: number | string;
  services_descriptions: string[];
};

export type ProfitOrderItem = {
  serviceOrderId: string;
  number: string;
  customerName: string;
  equipmentName: string;
  equipmentTypeName: string;
  technicianName: string;
  deliveredAt: string;
  revenue: number;
  partsCost: number;
  grossProfit: number;
  marginPct: number | null;
};

export type ProfitBreakdownRow = {
  key: string;
  label: string;
  orderCount: number;
  revenue: number;
  partsCost: number;
  grossProfit: number;
  marginPct: number | null;
};

export type ProfitWeeklyPoint = {
  key: string;
  label: string;
  grossProfit: number;
  revenue: number;
};

export type ComputedProfitReport = {
  orderCount: number;
  totalRevenue: number;
  totalPartsCost: number;
  totalGrossProfit: number;
  avgMarginPct: number | null;
  avgTicket: number | null;
  weekly: ProfitWeeklyPoint[];
  byTechnician: ProfitBreakdownRow[];
  byService: ProfitBreakdownRow[];
  byEquipmentType: ProfitBreakdownRow[];
  topProfitable: ProfitOrderItem[];
  leastProfitable: ProfitOrderItem[];
};

function accumulateGroup(
  map: Map<
    string,
    { key: string; label: string; orderCount: number; revenue: number; partsCost: number }
  >,
  key: string,
  label: string,
  revenue: number,
  partsCost: number,
) {
  const existing = map.get(key);
  if (existing) {
    existing.orderCount += 1;
    existing.revenue += revenue;
    existing.partsCost += partsCost;
  } else {
    map.set(key, {
      key,
      label,
      orderCount: 1,
      revenue,
      partsCost,
    });
  }
}

function finalizeBreakdown(
  map: Map<
    string,
    { key: string; label: string; orderCount: number; revenue: number; partsCost: number }
  >,
): ProfitBreakdownRow[] {
  return Array.from(map.values())
    .map((entry) => {
      const grossProfit = entry.revenue - entry.partsCost;
      return {
        ...entry,
        grossProfit,
        marginPct: entry.revenue > 0 ? (grossProfit / entry.revenue) * 100 : null,
      };
    })
    .sort((a, b) => b.grossProfit - a.grossProfit || b.revenue - a.revenue);
}

export function computeProfit(
  rows: ReadonlyArray<ProfitInputRow>,
): ComputedProfitReport {
  let totalRevenue = 0;
  let totalPartsCost = 0;
  const orders: ProfitOrderItem[] = [];

  const weeklyMap = new Map<
    string,
    { key: string; label: string; grossProfit: number; revenue: number }
  >();
  const techMap = new Map<
    string,
    { key: string; label: string; orderCount: number; revenue: number; partsCost: number }
  >();
  const serviceMap = new Map<
    string,
    { key: string; label: string; orderCount: number; revenue: number; partsCost: number }
  >();
  const equipMap = new Map<
    string,
    { key: string; label: string; orderCount: number; revenue: number; partsCost: number }
  >();

  for (const row of rows) {
    const revenue = Math.max(0, Number(row.revenue ?? 0));
    const partsCost = Math.max(0, Number(row.parts_cost ?? 0));
    const grossProfit = revenue - partsCost;
    const marginPct = revenue > 0 ? (grossProfit / revenue) * 100 : null;

    totalRevenue += revenue;
    totalPartsCost += partsCost;

    orders.push({
      serviceOrderId: row.service_order_id,
      number: row.number,
      customerName: row.customer_name || "Cliente não identificado",
      equipmentName: row.equipment_name || "Equipamento",
      equipmentTypeName: row.equipment_type_name || row.equipment_name || "Outros",
      technicianName: row.technician_name || "Sem técnico",
      deliveredAt: row.delivered_at,
      revenue,
      partsCost,
      grossProfit,
      marginPct,
    });

    if (row.delivered_at) {
      const week = getIsoWeekInfoSP(row.delivered_at);
      const w = weeklyMap.get(week.key);
      if (w) {
        w.grossProfit += grossProfit;
        w.revenue += revenue;
      } else {
        weeklyMap.set(week.key, {
          key: week.key,
          label: week.label,
          grossProfit,
          revenue,
        });
      }
    }

    accumulateGroup(
      techMap,
      row.assigned_technician_id ?? "none",
      row.assigned_technician_id ? row.technician_name || "Técnico" : "Sem técnico",
      revenue,
      partsCost,
    );

    const equipLabel =
      row.equipment_type_name?.trim() || row.equipment_name?.trim() || "Não informado";
    accumulateGroup(equipMap, equipLabel.toLocaleLowerCase("pt-BR"), equipLabel, revenue, partsCost);

    const uniqueServices = Array.from(
      new Set(
        (row.services_descriptions ?? [])
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    );
    if (uniqueServices.length === 0) {
      accumulateGroup(serviceMap, "__sem_servico__", "Somente peças / sem serviço", revenue, partsCost);
    } else {
      for (const svc of uniqueServices) {
        accumulateGroup(serviceMap, svc.toLocaleLowerCase("pt-BR"), svc, revenue, partsCost);
      }
    }
  }

  const totalGrossProfit = totalRevenue - totalPartsCost;
  const orderCount = orders.length;

  const topProfitable = [...orders]
    .sort((a, b) => b.grossProfit - a.grossProfit || b.revenue - a.revenue)
    .slice(0, 10);

  const leastProfitable = [...orders]
    .sort((a, b) => a.grossProfit - b.grossProfit || a.revenue - b.revenue)
    .slice(0, 10);

  return {
    orderCount,
    totalRevenue,
    totalPartsCost,
    totalGrossProfit,
    avgMarginPct: totalRevenue > 0 ? (totalGrossProfit / totalRevenue) * 100 : null,
    avgTicket: orderCount > 0 ? totalRevenue / orderCount : null,
    weekly: Array.from(weeklyMap.values()).sort((a, b) => a.key.localeCompare(b.key)),
    byTechnician: finalizeBreakdown(techMap),
    byService: finalizeBreakdown(serviceMap),
    byEquipmentType: finalizeBreakdown(equipMap),
    topProfitable,
    leastProfitable,
  };
}

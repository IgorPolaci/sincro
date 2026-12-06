import { classifyDefect } from "@/features/service-orders/dashboard-config";
import { daysBetween } from "@/features/service-orders/dashboard-utils";

export { classifyDefect };

export type WarrantyOriginalOrder = {
  id: string;
  number: string;
  assigned_technician_id: string | null;
  technician_name?: string | null;
  delivered_at: string | null;
};

export type WarrantyChildOrder = {
  id: string;
  number: string;
  warranty_reference_id: string | null;
  is_warranty: boolean;
  reported_defect: string | null;
  created_at: string;
  status_code?: string | null;
  status_name?: string | null;
  customer_name?: string | null;
  equipment_name?: string | null;
};

export type WarrantyServiceLink = {
  service_order_id: string;
  description: string;
};

export type WarrantyTechRow = {
  technicianId: string | null;
  name: string;
  delivered: number;
  returned: number;
  returnRatePct: number | null;
};

export type WarrantyServiceRow = {
  description: string;
  executed: number;
  returned: number;
  returnRatePct: number | null;
};

export type WarrantyReasonRow = {
  id: string;
  label: string;
  count: number;
  pct: number;
};

export type WarrantyPairItem = {
  childId: string;
  childNumber: string;
  originalId: string | null;
  originalNumber: string | null;
  customerName: string;
  equipmentName: string;
  originalTechnicianName: string;
  reasonLabel: string;
  statusName: string;
  createdAt: string;
  daysToReturn: number | null;
};

export type ComputedWarrantyReport = {
  deliveredOriginalsCount: number;
  cohortReturnedCount: number;
  returnRatePct: number | null;
  avgDaysToReturn: number | null;
  byOriginalTechnician: WarrantyTechRow[];
  byService: WarrantyServiceRow[];
  byReason: WarrantyReasonRow[];
  pairs: WarrantyPairItem[];
};

export function computeWarrantyRate(params: {
  deliveredOriginals: ReadonlyArray<WarrantyOriginalOrder>;
  warrantyChildren: ReadonlyArray<WarrantyChildOrder>;
  services: ReadonlyArray<WarrantyServiceLink>;
}): ComputedWarrantyReport {
  const { deliveredOriginals, warrantyChildren, services } = params;

  const originalById = new Map(deliveredOriginals.map((o) => [o.id, o]));
  const childrenByOriginalId = new Map<string, WarrantyChildOrder[]>();

  for (const child of warrantyChildren) {
    if (!child.is_warranty || !child.warranty_reference_id) continue;
    const list = childrenByOriginalId.get(child.warranty_reference_id) ?? [];
    list.push(child);
    childrenByOriginalId.set(child.warranty_reference_id, list);
  }

  let cohortReturnedCount = 0;
  let daysSum = 0;
  let daysCount = 0;

  const techMap = new Map<
    string,
    { technicianId: string | null; name: string; delivered: number; returned: number }
  >();

  for (const orig of deliveredOriginals) {
    const children = childrenByOriginalId.get(orig.id) ?? [];
    const hasReturn = children.length > 0;
    if (hasReturn) {
      cohortReturnedCount += 1;
      for (const child of children) {
        if (orig.delivered_at) {
          const days = daysBetween(orig.delivered_at, child.created_at);
          if (days >= 0) {
            daysSum += days;
            daysCount += 1;
          }
        }
      }
    }

    const techKey = orig.assigned_technician_id ?? "none";
    let techEntry = techMap.get(techKey);
    if (!techEntry) {
      techEntry = {
        technicianId: orig.assigned_technician_id,
        name: orig.assigned_technician_id
          ? (orig.technician_name?.trim() || "Técnico")
          : "Sem técnico",
        delivered: 0,
        returned: 0,
      };
      techMap.set(techKey, techEntry);
    }
    techEntry.delivered += 1;
    if (hasReturn) {
      techEntry.returned += 1;
    }
  }

  const serviceMap = new Map<
    string,
    { description: string; executedOrderIds: Set<string>; returnedOrderIds: Set<string> }
  >();

  for (const svc of services) {
    if (!originalById.has(svc.service_order_id)) continue;
    const desc = svc.description.trim();
    if (!desc) continue;
    let entry = serviceMap.get(desc);
    if (!entry) {
      entry = {
        description: desc,
        executedOrderIds: new Set<string>(),
        returnedOrderIds: new Set<string>(),
      };
      serviceMap.set(desc, entry);
    }
    entry.executedOrderIds.add(svc.service_order_id);
    if ((childrenByOriginalId.get(svc.service_order_id)?.length ?? 0) > 0) {
      entry.returnedOrderIds.add(svc.service_order_id);
    }
  }

  const relevantChildren = warrantyChildren.filter(
    (child) =>
      child.is_warranty &&
      (!child.warranty_reference_id || originalById.has(child.warranty_reference_id)),
  );

  const reasonMap = new Map<string, { id: string; label: string; count: number }>();
  const pairs: WarrantyPairItem[] = [];

  for (const child of relevantChildren) {
    const cat = classifyDefect(child.reported_defect);
    const existing = reasonMap.get(cat.id);
    if (existing) {
      existing.count += 1;
    } else {
      reasonMap.set(cat.id, { id: cat.id, label: cat.label, count: 1 });
    }

    const orig = child.warranty_reference_id
      ? originalById.get(child.warranty_reference_id)
      : undefined;
    const daysToReturn =
      orig?.delivered_at
        ? Math.max(0, daysBetween(orig.delivered_at, child.created_at))
        : null;

    pairs.push({
      childId: child.id,
      childNumber: child.number,
      originalId: orig?.id ?? null,
      originalNumber: orig?.number ?? null,
      customerName: child.customer_name?.trim() || "Cliente não identificado",
      equipmentName: child.equipment_name?.trim() || "Equipamento",
      originalTechnicianName: orig
        ? orig.assigned_technician_id
          ? (orig.technician_name?.trim() || "Técnico")
          : "Sem técnico"
        : "Não vinculada",
      reasonLabel: cat.label,
      statusName: child.status_name?.trim() || child.status_code || "Em aberto",
      createdAt: child.created_at,
      daysToReturn,
    });
  }

  const totalReasons = relevantChildren.length;
  const byReason: WarrantyReasonRow[] = Array.from(reasonMap.values())
    .map((r) => ({
      ...r,
      pct: totalReasons > 0 ? (r.count / totalReasons) * 100 : 0,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));

  const byOriginalTechnician: WarrantyTechRow[] = Array.from(techMap.values())
    .map((t) => ({
      ...t,
      returnRatePct: t.delivered > 0 ? (t.returned / t.delivered) * 100 : null,
    }))
    .sort(
      (a, b) =>
        b.returned - a.returned ||
        (b.returnRatePct ?? 0) - (a.returnRatePct ?? 0) ||
        a.name.localeCompare(b.name, "pt-BR"),
    );

  const byService: WarrantyServiceRow[] = Array.from(serviceMap.values())
    .map((s) => {
      const executed = s.executedOrderIds.size;
      const returned = s.returnedOrderIds.size;
      return {
        description: s.description,
        executed,
        returned,
        returnRatePct: executed > 0 ? (returned / executed) * 100 : null,
      };
    })
    .sort((a, b) => b.returned - a.returned || b.executed - a.executed);

  const deliveredOriginalsCount = deliveredOriginals.length;

  return {
    deliveredOriginalsCount,
    cohortReturnedCount,
    returnRatePct:
      deliveredOriginalsCount > 0
        ? (cohortReturnedCount / deliveredOriginalsCount) * 100
        : null,
    avgDaysToReturn: daysCount > 0 ? daysSum / daysCount : null,
    byOriginalTechnician,
    byService,
    byReason,
    pairs: pairs.sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
  };
}

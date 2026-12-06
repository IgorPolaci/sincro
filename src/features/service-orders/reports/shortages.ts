import {
  PARTS_WAITING_STATUS_CODES,
  isOpenStatus,
} from "@/features/service-orders/dashboard-config";
import { daysBetween } from "@/features/service-orders/dashboard-utils";

export type ShortageOpenOrderInput = {
  id: string;
  number: string;
  customer_name: string;
  status_code: string;
  status_entered_at: string | null;
  estimated_delivery_at: string | null;
  total: number | string | null;
};

export type ShortagePendingPartInput = {
  service_order_id: string;
  product_id: string;
  product_name: string;
  sku: string;
  quantity: number | string;
  inventory_applied: boolean;
};

export type ShortageOrderDetail = {
  id: string;
  number: string;
  customerName: string;
  estimatedDeliveryAt: string | null;
  daysWaitingPart: number | null;
  quantity: number;
};

export type ShortageItem = {
  productId: string;
  productName: string;
  sku: string;
  totalDemand: number;
  currentStock: number;
  shortage: number;
  blockedOrdersCount: number;
  blockedRevenueTotal: number;
  oldestWaitingDays: number | null;
  nearestDeadlineAt: string | null;
  isUrgent: boolean;
  orders: ShortageOrderDetail[];
};

export type WaitingWithoutPartOrder = {
  id: string;
  number: string;
  customerName: string;
  daysWaiting: number;
};

export type ComputedShortagesReport = {
  items: ShortageItem[];
  waitingWithoutParts: WaitingWithoutPartOrder[];
  totalMissingUnits: number;
  totalBlockedOrders: number;
  totalBlockedRevenue: number;
};

const PARTS_WAITING_SET = new Set<string>(PARTS_WAITING_STATUS_CODES);

export function computeShortages(params: {
  openOrders: ReadonlyArray<ShortageOpenOrderInput>;
  pendingParts: ReadonlyArray<ShortagePendingPartInput>;
  inventoryByProductId: ReadonlyMap<string, number>;
  now?: Date;
}): ComputedShortagesReport {
  const now = params.now ?? new Date();
  const nowMs = now.getTime();
  const urgentThresholdMs = nowMs + 3 * 24 * 60 * 60 * 1000;

  const openOrdersById = new Map<string, ShortageOpenOrderInput>();
  for (const order of params.openOrders) {
    if (isOpenStatus(order.status_code)) {
      openOrdersById.set(order.id, order);
    }
  }

  const orderIdsWithPendingParts = new Set<string>();
  const groups = new Map<
    string,
    {
      productId: string;
      productName: string;
      sku: string;
      totalDemand: number;
      orderMap: Map<string, { order: ShortageOpenOrderInput; quantity: number }>;
    }
  >();

  for (const part of params.pendingParts) {
    if (part.inventory_applied) continue;
    const order = openOrdersById.get(part.service_order_id);
    if (!order) continue;

    const qty = Math.max(0, Number(part.quantity ?? 0));
    if (qty <= 0) continue;

    orderIdsWithPendingParts.add(order.id);

    let group = groups.get(part.product_id);
    if (!group) {
      group = {
        productId: part.product_id,
        productName: part.product_name,
        sku: part.sku,
        totalDemand: 0,
        orderMap: new Map(),
      };
      groups.set(part.product_id, group);
    }

    group.totalDemand += qty;
    const existingOrder = group.orderMap.get(order.id);
    if (existingOrder) {
      existingOrder.quantity += qty;
    } else {
      group.orderMap.set(order.id, { order, quantity: qty });
    }
  }

  const items: ShortageItem[] = [];
  const uniqueBlockedOrderIds = new Set<string>();
  let totalMissingUnits = 0;

  for (const group of groups.values()) {
    const currentStock = Math.max(
      0,
      Number(params.inventoryByProductId.get(group.productId) ?? 0),
    );
    const shortage = Math.max(0, group.totalDemand - currentStock);
    if (shortage <= 0) continue;

    totalMissingUnits += shortage;

    let blockedRevenueTotal = 0;
    let oldestWaitingDays: number | null = null;
    let nearestDeadlineAt: string | null = null;
    let nearestDeadlineMs = Infinity;
    const orders: ShortageOrderDetail[] = [];

    for (const { order, quantity } of group.orderMap.values()) {
      uniqueBlockedOrderIds.add(order.id);
      blockedRevenueTotal += Math.max(0, Number(order.total ?? 0));

      const isWaitingParts = PARTS_WAITING_SET.has(
        order.status_code.trim().toUpperCase(),
      );
      const daysWaitingPart =
        isWaitingParts && order.status_entered_at
          ? Math.max(0, Math.floor(daysBetween(order.status_entered_at, now)))
          : null;

      if (
        daysWaitingPart !== null &&
        (oldestWaitingDays === null || daysWaitingPart > oldestWaitingDays)
      ) {
        oldestWaitingDays = daysWaitingPart;
      }

      if (order.estimated_delivery_at) {
        const dueMs = new Date(order.estimated_delivery_at).getTime();
        if (!Number.isNaN(dueMs) && dueMs < nearestDeadlineMs) {
          nearestDeadlineMs = dueMs;
          nearestDeadlineAt = order.estimated_delivery_at;
        }
      }

      orders.push({
        id: order.id,
        number: order.number,
        customerName: order.customer_name || "Cliente não identificado",
        estimatedDeliveryAt: order.estimated_delivery_at,
        daysWaitingPart,
        quantity,
      });
    }

    const isUrgent =
      nearestDeadlineMs !== Infinity && nearestDeadlineMs < urgentThresholdMs;

    orders.sort((a, b) => {
      const aTime = a.estimatedDeliveryAt
        ? new Date(a.estimatedDeliveryAt).getTime()
        : Infinity;
      const bTime = b.estimatedDeliveryAt
        ? new Date(b.estimatedDeliveryAt).getTime()
        : Infinity;
      return aTime - bTime;
    });

    items.push({
      productId: group.productId,
      productName: group.productName,
      sku: group.sku,
      totalDemand: group.totalDemand,
      currentStock,
      shortage,
      blockedOrdersCount: group.orderMap.size,
      blockedRevenueTotal,
      oldestWaitingDays,
      nearestDeadlineAt,
      isUrgent,
      orders,
    });
  }

  items.sort((a, b) => {
    const aDue = a.nearestDeadlineAt ? new Date(a.nearestDeadlineAt).getTime() : Infinity;
    const bDue = b.nearestDeadlineAt ? new Date(b.nearestDeadlineAt).getTime() : Infinity;
    if (aDue !== bDue) return aDue - bDue;

    const aWait = a.oldestWaitingDays ?? -1;
    const bWait = b.oldestWaitingDays ?? -1;
    if (aWait !== bWait) return bWait - aWait;

    return b.shortage - a.shortage;
  });

  const waitingWithoutParts: WaitingWithoutPartOrder[] = [];
  for (const order of openOrdersById.values()) {
    if (!PARTS_WAITING_SET.has(order.status_code.trim().toUpperCase())) continue;
    if (orderIdsWithPendingParts.has(order.id)) continue;

    waitingWithoutParts.push({
      id: order.id,
      number: order.number,
      customerName: order.customer_name || "Cliente não identificado",
      daysWaiting: order.status_entered_at
        ? Math.max(0, Math.floor(daysBetween(order.status_entered_at, now)))
        : 0,
    });
  }

  waitingWithoutParts.sort((a, b) => b.daysWaiting - a.daysWaiting);

  let totalBlockedRevenue = 0;
  for (const id of uniqueBlockedOrderIds) {
    const ord = openOrdersById.get(id);
    if (ord) {
      totalBlockedRevenue += Math.max(0, Number(ord.total ?? 0));
    }
  }

  return {
    items,
    waitingWithoutParts,
    totalMissingUnits,
    totalBlockedOrders: uniqueBlockedOrderIds.size,
    totalBlockedRevenue,
  };
}

export function formatShoppingListText(
  items: ReadonlyArray<Pick<ShortageItem, "shortage" | "productName" | "sku">>,
): string {
  return items
    .map((item) => `${item.shortage}x ${item.productName} — SKU ${item.sku}`)
    .join("\n");
}

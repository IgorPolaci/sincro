import type { BusinessUnit } from "@/lib/business-units";

export type ReportUnit = Pick<BusinessUnit, "id" | "name" | "type"> & {
  organization_id?: string;
};

export type ReportProductCatalogItem = {
  id: string;
  organization_id?: string;
  name: string;
  sku: string | null;
  is_accessory: boolean;
};

export type ReportCounterSale = {
  id: string;
  organization_id?: string;
  business_unit_id: string;
  customer_id?: string | null;
  status: string;
  subtotal?: number | string | null;
  discount?: number | string | null;
  total?: number | string | null;
  created_at: string;
};

export type ReportCounterSaleItem = {
  id?: string;
  sale_id: string;
  organization_id?: string;
  product_id: string;
  product_name?: string | null;
  sku?: string | null;
  quantity: number | string;
  unit_price: number | string;
  discount?: number | string | null;
  total?: number | string | null;
};

export type ReportOnlineOrder = {
  id: string;
  organization_id?: string;
  business_unit_id: string;
  customer_id?: string | null;
  status: string;
  subtotal?: number | string | null;
  discount?: number | string | null;
  delivery_fee?: number | string | null;
  total?: number | string | null;
  created_at: string;
  delivered_at?: string | null;
};

export type ReportOnlineOrderItem = {
  id?: string;
  order_id: string;
  organization_id?: string;
  product_id: string;
  product_name?: string | null;
  sku?: string | null;
  quantity: number | string;
  unit_price: number | string;
  total?: number | string | null;
};

export type ReportReturnMovement = {
  organization_id?: string;
  business_unit_id: string;
  product_id: string;
  type: string;
  quantity: number | string;
  reference_type?: string | null;
  reference_id?: string | null;
};

export type CounterAccessoryReportRow = {
  productId: string;
  productName: string;
  sku: string;
  netQuantity: number;
  netAmount: number;
};

export type CounterAccessoriesReport = {
  rows: CounterAccessoryReportRow[];
  totalQuantity: number;
  totalAmount: number;
};

export type TopSellingProductRow = {
  rank: number;
  productId: string;
  productName: string;
  sku: string;
  isAccessory: boolean;
  totalQuantity: number;
  technicalAssistanceQuantity: number;
  storeDeliveryQuantity: number;
  byUnitId: Record<string, number>;
  totalAmount: number;
};

export type TopSellingProductsReport = {
  rows: TopSellingProductRow[];
  totalQuantity: number;
  technicalAssistanceQuantity: number;
  storeDeliveryQuantity: number;
  totalAmount: number;
};

export type AuthorizedReportScope = {
  scopeValue: string;
  mode: "all" | "unit";
  selectedUnit: ReportUnit | null;
  scopedUnitIds: string[];
  authorizedUnits: ReportUnit[];
};

const ACTIVE_COMMERCIAL_ORDER_STATUSES = new Set([
  "CONFIRMED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
]);

export function resolveAuthorizedReportScope({
  scope,
  current,
  units,
  organizationId,
}: {
  scope?: string;
  current: ReportUnit | null;
  units: ReportUnit[];
  organizationId?: string;
}): AuthorizedReportScope {
  const authorizedUnits = units.filter((unit) => !organizationId || !unit.organization_id || unit.organization_id === organizationId);
  const authorizedById = new Map(authorizedUnits.map((unit) => [unit.id, unit]));
  const normalizedScope = (scope ?? "current").trim() || "current";

  if (normalizedScope === "all") {
    return {
      scopeValue: "all",
      mode: "all",
      selectedUnit: null,
      scopedUnitIds: authorizedUnits.map((unit) => unit.id),
      authorizedUnits,
    };
  }

  if (normalizedScope === "current") {
    const validCurrent = current && authorizedById.has(current.id) ? authorizedById.get(current.id)! : null;
    return {
      scopeValue: "current",
      mode: "unit",
      selectedUnit: validCurrent,
      scopedUnitIds: validCurrent ? [validCurrent.id] : [],
      authorizedUnits,
    };
  }

  const explicitUnit = authorizedById.get(normalizedScope) ?? null;
  if (explicitUnit) {
    return {
      scopeValue: explicitUnit.id,
      mode: "unit",
      selectedUnit: explicitUnit,
      scopedUnitIds: [explicitUnit.id],
      authorizedUnits,
    };
  }

  return {
    scopeValue: normalizedScope,
    mode: "unit",
    selectedUnit: null,
    scopedUnitIds: [],
    authorizedUnits,
  };
}

export function buildCounterAccessoriesReport({
  sales,
  saleItems,
  products,
  returnMovements = [],
  authorizedUnitIds,
  scopedUnitIds,
  organizationId,
  from,
  to,
}: {
  sales: ReportCounterSale[];
  saleItems: ReportCounterSaleItem[];
  products: ReportProductCatalogItem[];
  returnMovements?: ReportReturnMovement[];
  authorizedUnitIds: string[];
  scopedUnitIds?: string[];
  organizationId?: string;
  from?: string;
  to?: string;
}): CounterAccessoriesReport {
  const allowedUnits = resolveAllowedUnitSet(authorizedUnitIds, scopedUnitIds);
  const productsById = new Map<string, ReportProductCatalogItem>();
  for (const product of products) {
    if (organizationId && product.organization_id && product.organization_id !== organizationId) continue;
    productsById.set(product.id, product);
  }

  const validSalesById = new Map<string, ReportCounterSale>();
  for (const sale of sales) {
    if (sale.status !== "COMPLETED") continue;
    if (organizationId && sale.organization_id && sale.organization_id !== organizationId) continue;
    if (!allowedUnits.has(sale.business_unit_id)) continue;
    if (!isDateInPeriod(sale.created_at, from, to)) continue;
    validSalesById.set(sale.id, sale);
  }

  const itemsBySaleId = new Map<string, ReportCounterSaleItem[]>();
  for (const item of saleItems) {
    if (!validSalesById.has(item.sale_id)) continue;
    if (organizationId && item.organization_id && item.organization_id !== organizationId) continue;
    const list = itemsBySaleId.get(item.sale_id) ?? [];
    list.push(item);
    itemsBySaleId.set(item.sale_id, list);
  }

  const returnsBySaleAndProduct = buildReturnLookup(returnMovements, "SALE", allowedUnits, organizationId);
  const aggregated = new Map<string, CounterAccessoryReportRow>();

  for (const [saleId, sale] of validSalesById.entries()) {
    const lines = itemsBySaleId.get(saleId) ?? [];
    if (!lines.length) continue;

    const evaluatedLines = allocateDiscountsAcrossLines(
      lines.map((line) => ({
        item: line,
        quantity: Math.max(0, Number(line.quantity) || 0),
        baseAmount: computeLineAfterItemDiscount(line),
      })),
      Math.max(0, Number(sale.discount ?? 0) || 0),
    );

    for (const evaluated of evaluatedLines) {
      if (evaluated.quantity <= 0) continue;
      const catalogProduct = productsById.get(evaluated.item.product_id);
      if (!catalogProduct || catalogProduct.is_accessory !== true) continue;

      const returnKey = `${saleId}:${evaluated.item.product_id}`;
      const returnedSoFar = returnsBySaleAndProduct.get(returnKey) ?? 0;
      const deductedReturn = Math.min(evaluated.quantity, returnedSoFar);
      if (deductedReturn > 0) {
        returnsBySaleAndProduct.set(returnKey, roundQuantity(returnedSoFar - deductedReturn));
      }

      const netQty = roundQuantity(evaluated.quantity - deductedReturn);
      if (netQty <= 0) continue;

      const netLineAmount =
        deductedReturn > 0
          ? roundMoney(evaluated.netAmount * (netQty / evaluated.quantity))
          : evaluated.netAmount;

      const existing = aggregated.get(catalogProduct.id);
      if (existing) {
        existing.netQuantity = roundQuantity(existing.netQuantity + netQty);
        existing.netAmount = roundMoney(existing.netAmount + netLineAmount);
      } else {
        aggregated.set(catalogProduct.id, {
          productId: catalogProduct.id,
          productName: catalogProduct.name || evaluated.item.product_name || "Produto",
          sku: catalogProduct.sku || evaluated.item.sku || "Sem SKU",
          netQuantity: netQty,
          netAmount: netLineAmount,
        });
      }
    }
  }

  const rows = [...aggregated.values()]
    .filter((row) => row.netQuantity > 0)
    .sort((a, b) => b.netQuantity - a.netQuantity || b.netAmount - a.netAmount || a.productName.localeCompare(b.productName, "pt-BR"));

  const totalQuantity = roundQuantity(rows.reduce((sum, row) => sum + row.netQuantity, 0));
  const totalAmount = roundMoney(rows.reduce((sum, row) => sum + row.netAmount, 0));

  return { rows, totalQuantity, totalAmount };
}

export function buildTopSellingProductsReport({
  sales,
  saleItems,
  onlineOrders = [],
  onlineOrderItems = [],
  products,
  units,
  scopedUnitIds,
  returnMovements = [],
  organizationId,
  from,
  to,
}: {
  sales: ReportCounterSale[];
  saleItems: ReportCounterSaleItem[];
  onlineOrders?: ReportOnlineOrder[];
  onlineOrderItems?: ReportOnlineOrderItem[];
  products: ReportProductCatalogItem[];
  units: ReportUnit[];
  scopedUnitIds?: string[];
  returnMovements?: ReportReturnMovement[];
  organizationId?: string;
  from?: string;
  to?: string;
}): TopSellingProductsReport {
  const authorizedUnits = units.filter((unit) => !organizationId || !unit.organization_id || unit.organization_id === organizationId);
  const authorizedUnitIds = authorizedUnits.map((unit) => unit.id);
  const allowedUnits = resolveAllowedUnitSet(authorizedUnitIds, scopedUnitIds);
  const unitTypeById = new Map(authorizedUnits.map((unit) => [unit.id, unit.type]));

  const productsById = new Map<string, ReportProductCatalogItem>();
  for (const product of products) {
    if (organizationId && product.organization_id && product.organization_id !== organizationId) continue;
    productsById.set(product.id, product);
  }

  const aggregated = new Map<
    string,
    {
      productId: string;
      productName: string;
      sku: string;
      isAccessory: boolean;
      totalQuantity: number;
      technicalAssistanceQuantity: number;
      storeDeliveryQuantity: number;
      byUnitId: Record<string, number>;
      totalAmount: number;
    }
  >();

  function accumulateLine({
    productId,
    fallbackName,
    fallbackSku,
    unitId,
    netQty,
    netAmount,
  }: {
    productId: string;
    fallbackName?: string | null;
    fallbackSku?: string | null;
    unitId: string;
    netQty: number;
    netAmount: number;
  }) {
    if (netQty <= 0 || !allowedUnits.has(unitId)) return;
    const catalogProduct = productsById.get(productId);
    if (organizationId && products.length > 0 && !catalogProduct) return;

    const unitType = unitTypeById.get(unitId);
    const existing = aggregated.get(productId) ?? {
      productId,
      productName: catalogProduct?.name || fallbackName || "Produto",
      sku: catalogProduct?.sku || fallbackSku || "Sem SKU",
      isAccessory: Boolean(catalogProduct?.is_accessory),
      totalQuantity: 0,
      technicalAssistanceQuantity: 0,
      storeDeliveryQuantity: 0,
      byUnitId: {},
      totalAmount: 0,
    };

    existing.totalQuantity = roundQuantity(existing.totalQuantity + netQty);
    existing.totalAmount = roundMoney(existing.totalAmount + netAmount);
    existing.byUnitId[unitId] = roundQuantity((existing.byUnitId[unitId] ?? 0) + netQty);
    if (unitType === "TECHNICAL_ASSISTANCE") {
      existing.technicalAssistanceQuantity = roundQuantity(existing.technicalAssistanceQuantity + netQty);
    } else if (unitType === "STORE_DELIVERY") {
      existing.storeDeliveryQuantity = roundQuantity(existing.storeDeliveryQuantity + netQty);
    }
    aggregated.set(productId, existing);
  }

  // 1. Counter sales (PDV)
  const validSalesById = new Map<string, ReportCounterSale>();
  for (const sale of sales) {
    if (sale.status !== "COMPLETED") continue;
    if (organizationId && sale.organization_id && sale.organization_id !== organizationId) continue;
    if (!allowedUnits.has(sale.business_unit_id)) continue;
    if (!isDateInPeriod(sale.created_at, from, to)) continue;
    validSalesById.set(sale.id, sale);
  }

  const saleItemsBySaleId = new Map<string, ReportCounterSaleItem[]>();
  for (const item of saleItems) {
    if (!validSalesById.has(item.sale_id)) continue;
    if (organizationId && item.organization_id && item.organization_id !== organizationId) continue;
    const list = saleItemsBySaleId.get(item.sale_id) ?? [];
    list.push(item);
    saleItemsBySaleId.set(item.sale_id, list);
  }

  const saleReturns = buildReturnLookup(returnMovements, "SALE", allowedUnits, organizationId);

  for (const [saleId, sale] of validSalesById.entries()) {
    const lines = saleItemsBySaleId.get(saleId) ?? [];
    if (!lines.length) continue;

    const evaluatedLines = allocateDiscountsAcrossLines(
      lines.map((line) => ({
        item: line,
        quantity: Math.max(0, Number(line.quantity) || 0),
        baseAmount: computeLineAfterItemDiscount(line),
      })),
      Math.max(0, Number(sale.discount ?? 0) || 0),
    );

    for (const evaluated of evaluatedLines) {
      if (evaluated.quantity <= 0) continue;
      const returnKey = `${saleId}:${evaluated.item.product_id}`;
      const returnedSoFar = saleReturns.get(returnKey) ?? 0;
      const deductedReturn = Math.min(evaluated.quantity, returnedSoFar);
      if (deductedReturn > 0) {
        saleReturns.set(returnKey, roundQuantity(returnedSoFar - deductedReturn));
      }

      const netQty = roundQuantity(evaluated.quantity - deductedReturn);
      if (netQty <= 0) continue;

      const netAmount =
        deductedReturn > 0
          ? roundMoney(evaluated.netAmount * (netQty / evaluated.quantity))
          : evaluated.netAmount;

      accumulateLine({
        productId: evaluated.item.product_id,
        fallbackName: evaluated.item.product_name,
        fallbackSku: evaluated.item.sku,
        unitId: sale.business_unit_id,
        netQty,
        netAmount,
      });
    }
  }

  // 2. Online / Delivery orders
  const validOrdersById = new Map<string, ReportOnlineOrder>();
  for (const order of onlineOrders) {
    if (!ACTIVE_COMMERCIAL_ORDER_STATUSES.has(order.status)) continue;
    if (organizationId && order.organization_id && order.organization_id !== organizationId) continue;
    if (!allowedUnits.has(order.business_unit_id)) continue;
    const referenceDate = order.delivered_at ?? order.created_at;
    if (!isDateInPeriod(referenceDate, from, to)) continue;
    validOrdersById.set(order.id, order);
  }

  const orderItemsByOrderId = new Map<string, ReportOnlineOrderItem[]>();
  for (const item of onlineOrderItems) {
    if (!validOrdersById.has(item.order_id)) continue;
    if (organizationId && item.organization_id && item.organization_id !== organizationId) continue;
    const list = orderItemsByOrderId.get(item.order_id) ?? [];
    list.push(item);
    orderItemsByOrderId.set(item.order_id, list);
  }

  const orderReturns = buildReturnLookup(returnMovements, "ONLINE_ORDER", allowedUnits, organizationId);

  for (const [orderId, order] of validOrdersById.entries()) {
    const lines = orderItemsByOrderId.get(orderId) ?? [];
    if (!lines.length) continue;

    const evaluatedLines = allocateDiscountsAcrossLines(
      lines.map((line) => ({
        item: line,
        quantity: Math.max(0, Number(line.quantity) || 0),
        baseAmount:
          line.total !== undefined && line.total !== null
            ? roundMoney(Math.max(0, Number(line.total) || 0))
            : roundMoney(Math.max(0, (Number(line.quantity) || 0) * (Number(line.unit_price) || 0))),
      })),
      Math.max(0, Number(order.discount ?? 0) || 0),
    );

    for (const evaluated of evaluatedLines) {
      if (evaluated.quantity <= 0) continue;
      const returnKey = `${orderId}:${evaluated.item.product_id}`;
      const returnedSoFar = orderReturns.get(returnKey) ?? 0;
      const deductedReturn = Math.min(evaluated.quantity, returnedSoFar);
      if (deductedReturn > 0) {
        orderReturns.set(returnKey, roundQuantity(returnedSoFar - deductedReturn));
      }

      const netQty = roundQuantity(evaluated.quantity - deductedReturn);
      if (netQty <= 0) continue;

      const netAmount =
        deductedReturn > 0
          ? roundMoney(evaluated.netAmount * (netQty / evaluated.quantity))
          : evaluated.netAmount;

      accumulateLine({
        productId: evaluated.item.product_id,
        fallbackName: evaluated.item.product_name,
        fallbackSku: evaluated.item.sku,
        unitId: order.business_unit_id,
        netQty,
        netAmount,
      });
    }
  }

  const rows: TopSellingProductRow[] = [...aggregated.values()]
    .filter((row) => row.totalQuantity > 0)
    .sort(
      (a, b) =>
        b.totalQuantity - a.totalQuantity ||
        b.totalAmount - a.totalAmount ||
        a.productName.localeCompare(b.productName, "pt-BR"),
    )
    .map((row, index) => ({
      ...row,
      rank: index + 1,
    }));

  const totalQuantity = roundQuantity(rows.reduce((sum, row) => sum + row.totalQuantity, 0));
  const technicalAssistanceQuantity = roundQuantity(
    rows.reduce((sum, row) => sum + row.technicalAssistanceQuantity, 0),
  );
  const storeDeliveryQuantity = roundQuantity(rows.reduce((sum, row) => sum + row.storeDeliveryQuantity, 0));
  const totalAmount = roundMoney(rows.reduce((sum, row) => sum + row.totalAmount, 0));

  return {
    rows,
    totalQuantity,
    technicalAssistanceQuantity,
    storeDeliveryQuantity,
    totalAmount,
  };
}

function resolveAllowedUnitSet(authorizedUnitIds: string[], scopedUnitIds?: string[]) {
  const authorizedSet = new Set(authorizedUnitIds);
  if (!scopedUnitIds) return authorizedSet;
  return new Set(scopedUnitIds.filter((id) => authorizedSet.has(id)));
}

function isDateInPeriod(isoOrDate: string, from?: string, to?: string) {
  if (!from && !to) return true;
  const datePart = isoOrDate.slice(0, 10);
  if (from && datePart < from) return false;
  if (to && datePart > to) return false;
  return true;
}

function computeLineAfterItemDiscount(line: ReportCounterSaleItem) {
  const qty = Math.max(0, Number(line.quantity) || 0);
  const unitPrice = Math.max(0, Number(line.unit_price) || 0);
  const gross = roundMoney(qty * unitPrice);
  const itemDiscount = Math.min(gross, Math.max(0, Number(line.discount ?? 0) || 0));
  const afterDiscount = roundMoney(gross - itemDiscount);
  if (line.total !== undefined && line.total !== null) {
    const explicitTotal = roundMoney(Math.max(0, Number(line.total) || 0));
    return Math.min(explicitTotal, afterDiscount);
  }
  return afterDiscount;
}

function allocateDiscountsAcrossLines<T>(
  lines: { item: T; quantity: number; baseAmount: number }[],
  headerDiscount: number,
): { item: T; quantity: number; baseAmount: number; netAmount: number }[] {
  const linesSubtotal = roundMoney(lines.reduce((sum, line) => sum + line.baseAmount, 0));
  const applicableDiscount = Math.min(linesSubtotal, Math.max(0, roundMoney(headerDiscount)));

  if (applicableDiscount <= 0 || linesSubtotal <= 0) {
    return lines.map((line) => ({ ...line, netAmount: line.baseAmount }));
  }

  let allocatedDiscount = 0;
  const result = lines.map((line) => {
    const share = roundMoney((applicableDiscount * line.baseAmount) / linesSubtotal);
    const boundedShare = Math.min(line.baseAmount, share);
    allocatedDiscount = roundMoney(allocatedDiscount + boundedShare);
    return {
      ...line,
      netAmount: roundMoney(line.baseAmount - boundedShare),
    };
  });

  const remainder = roundMoney(applicableDiscount - allocatedDiscount);
  if (remainder !== 0) {
    for (let i = result.length - 1; i >= 0; i--) {
      const candidate = roundMoney(result[i].netAmount - remainder);
      if (candidate >= 0 && candidate <= result[i].baseAmount) {
        result[i].netAmount = candidate;
        break;
      }
    }
  }

  return result;
}

function buildReturnLookup(
  movements: ReportReturnMovement[],
  expectedReferenceType: "SALE" | "ONLINE_ORDER",
  allowedUnits: Set<string>,
  organizationId?: string,
) {
  const lookup = new Map<string, number>();
  for (const movement of movements) {
    if (movement.reference_type !== expectedReferenceType || !movement.reference_id) continue;
    if (!["RETURN", "CANCELLATION"].includes(movement.type)) continue;
    if (organizationId && movement.organization_id && movement.organization_id !== organizationId) continue;
    if (!allowedUnits.has(movement.business_unit_id)) continue;
    const qty = Math.abs(Number(movement.quantity) || 0);
    if (qty <= 0) continue;
    const key = `${movement.reference_id}:${movement.product_id}`;
    lookup.set(key, roundQuantity((lookup.get(key) ?? 0) + qty));
  }
  return lookup;
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundQuantity(value: number) {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

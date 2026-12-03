import type { BusinessUnit } from "@/lib/business-units";

export type ReportUnit = Pick<BusinessUnit, "id" | "name" | "type"> & {
  organization_id?: string;
};

export type ReportProductCatalogItem = {
  id: string;
  organization_id?: string;
  business_unit_id?: string;
  name: string;
  sku: string | null;
  is_accessory: boolean;
  minimum_stock?: number | null;
  current_stock?: number | null;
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

export type ReportServiceOrder = {
  id: string;
  organization_id?: string;
  business_unit_id: string;
  customer_id?: string | null;
  status_code?: string;
  status?: string;
  total?: number | string | null;
  billed_at?: string | null;
  history_billed_at?: string | null;
  created_at?: string;
  updated_at?: string | null;
};

export type ReportServiceOrderStatusHistory = {
  service_order_id: string;
  changed_at: string;
};

export type ReportReturnMovement = {
  organization_id?: string;
  business_unit_id: string;
  product_id: string;
  type: string;
  quantity: number | string;
  reference_type?: string | null;
  reference_id?: string | null;
  created_at?: string;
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

export type ReplenishmentRankingRow = {
  rank: number;
  productId: string;
  productName: string;
  sku: string;
  isAccessory: boolean;
  netQuantity: number;
  netQuantitySold: number;
  currentStock: number;
  minimumStock: number | null;
  totalAmount: number;
};

export type ReplenishmentRankingReport = {
  rows: ReplenishmentRankingRow[];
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
  mode: "unit";
  selectedUnit: ReportUnit | null;
  scopedUnitIds: string[];
  authorizedUnits: ReportUnit[];
};

export type UnitSalesComposition = {
  unitId: string;
  unitName: string;
  unitType: "TECHNICAL_ASSISTANCE" | "STORE_DELIVERY";
  from?: string;
  to?: string;
  counterSalesTotal: number;
  counterTotal: number;
  counterSalesCount: number;
  deliverySalesTotal: number;
  deliveryTotal: number | null;
  deliverySalesCount: number;
  serviceOrdersTotal: number;
  serviceOrderTotal: number;
  serviceOrdersCount: number;
  totalSales: number;
  totalOperations: number;
  readFailure: boolean;
  hasFailure: boolean;
  isConfirmedZero: boolean;
  legacyGapsCount: number;
};

/**
 * Returns date in YYYY-MM-DD in the given timezone (default America/Sao_Paulo).
 */
export function getLocalDateString(isoOrDate: string | Date, timeZone = "America/Sao_Paulo"): string {
  const date = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (isNaN(date.getTime())) return "";
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(date);
}

/**
 * Checks whether an ISO timestamp falls into the given [from, to] local days.
 */
export function isDateInPeriod(
  isoOrDate: string | Date | null | undefined,
  from?: string,
  to?: string,
  timeZone = "America/Sao_Paulo",
): boolean {
  if (!isoOrDate) return false;
  const localDate = getLocalDateString(isoOrDate, timeZone);
  if (!localDate) return false;
  if (from && localDate < from) return false;
  if (to && localDate > to) return false;
  return true;
}

/**
 * Resolves authorized scope strictly for the active business unit.
 * Mode "all" is completely removed.
 */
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
  const authorizedUnits = units.filter(
    (unit) => !organizationId || !unit.organization_id || unit.organization_id === organizationId,
  );
  const authorizedById = new Map(authorizedUnits.map((unit) => [unit.id, unit]));
  const normalizedScope = (scope ?? "current").trim() || "current";

  if (normalizedScope === "current") {
    const validCurrent = current && authorizedById.has(current.id) ? authorizedById.get(current.id)! : authorizedUnits[0] ?? null;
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

/**
 * Calculates "Vendas da unidade" with exact channel composition and timezone boundaries.
 */
export function calculateUnitSales({
  unit,
  sales,
  counterSales,
  onlineOrders,
  serviceOrders,
  from,
  to,
  organizationId,
  timeZone = "America/Sao_Paulo",
  readFailure = false,
}: {
  unit: ReportUnit;
  sales?: ReportCounterSale[] | null;
  counterSales?: ReportCounterSale[] | null;
  onlineOrders?: ReportOnlineOrder[] | null;
  serviceOrders?: ReportServiceOrder[] | null;
  from?: string;
  to?: string;
  organizationId?: string;
  timeZone?: string;
  readFailure?: boolean;
}): UnitSalesComposition {
  const isFailure =
    readFailure ||
    sales === null ||
    counterSales === null ||
    onlineOrders === null ||
    serviceOrders === null;

  if (isFailure) {
    return {
      unitId: unit.id,
      unitName: unit.name,
      unitType: unit.type,
      from,
      to,
      counterSalesTotal: 0,
      counterTotal: 0,
      counterSalesCount: 0,
      deliverySalesTotal: 0,
      deliveryTotal: null,
      deliverySalesCount: 0,
      serviceOrdersTotal: 0,
      serviceOrderTotal: 0,
      serviceOrdersCount: 0,
      totalSales: 0,
      totalOperations: 0,
      readFailure: true,
      hasFailure: true,
      isConfirmedZero: false,
      legacyGapsCount: 0,
    };
  }

  const effectiveSales = counterSales ?? sales ?? [];
  const effectiveOnlineOrders = onlineOrders ?? [];
  const effectiveServiceOrders = serviceOrders ?? [];

  let counterSalesTotal = 0;
  let counterSalesCount = 0;
  let deliverySalesTotal = 0;
  let deliverySalesCount = 0;
  let serviceOrdersTotal = 0;
  let serviceOrdersCount = 0;
  let legacyGapsCount = 0;

  // 1. Counter sales (PDV): event date is conclusion (created_at), status COMPLETED
  if (unit.type === "STORE_DELIVERY" || unit.type === "TECHNICAL_ASSISTANCE") {
    for (const sale of effectiveSales) {
      if (sale.business_unit_id !== unit.id) continue;
      if (organizationId && sale.organization_id && sale.organization_id !== organizationId) continue;
      if (sale.status !== "COMPLETED") continue;
      if (!isDateInPeriod(sale.created_at, from, to, timeZone)) continue;

      counterSalesTotal = roundMoney(counterSalesTotal + Math.max(0, Number(sale.total) || 0));
      counterSalesCount += 1;
    }
  }

  // 2. Delivery: event date is effective delivery (delivered_at), status DELIVERED
  if (unit.type === "STORE_DELIVERY") {
    for (const order of effectiveOnlineOrders) {
      if (order.business_unit_id !== unit.id) continue;
      if (organizationId && order.organization_id && order.organization_id !== organizationId) continue;
      if (order.status !== "DELIVERED") continue;

      const eventDate = order.delivered_at;
      if (!eventDate) continue;
      if (!isDateInPeriod(eventDate, from, to, timeZone)) continue;

      deliverySalesTotal = roundMoney(deliverySalesTotal + Math.max(0, Number(order.total) || 0));
      deliverySalesCount += 1;
    }
  }

  // 3. Technical Assistance OS: event date is billing (billed_at or history_billed_at)
  if (unit.type === "TECHNICAL_ASSISTANCE") {
    for (const os of effectiveServiceOrders) {
      if (os.business_unit_id !== unit.id) continue;
      if (organizationId && os.organization_id && os.organization_id !== organizationId) continue;
      const statusCode = os.status_code || os.status;
      if (!statusCode || !["FATURADO", "FECHADO"].includes(statusCode)) continue;

      const billingDate = os.billed_at || os.history_billed_at;
      if (!billingDate) {
        legacyGapsCount += 1;
        continue;
      }
      if (!isDateInPeriod(billingDate, from, to, timeZone)) continue;

      serviceOrdersTotal = roundMoney(serviceOrdersTotal + Math.max(0, Number(os.total) || 0));
      serviceOrdersCount += 1;
    }
  }

  const totalSales = roundMoney(counterSalesTotal + deliverySalesTotal + serviceOrdersTotal);
  const totalOperations = counterSalesCount + deliverySalesCount + serviceOrdersCount;

  return {
    unitId: unit.id,
    unitName: unit.name,
    unitType: unit.type,
    from,
    to,
    counterSalesTotal,
    counterTotal: counterSalesTotal,
    counterSalesCount,
    deliverySalesTotal,
    deliveryTotal: deliverySalesTotal,
    deliverySalesCount,
    serviceOrdersTotal,
    serviceOrderTotal: serviceOrdersTotal,
    serviceOrdersCount,
    totalSales,
    totalOperations,
    readFailure: false,
    hasFailure: false,
    isConfirmedZero: totalOperations === 0,
    legacyGapsCount,
  };
}

/**
 * Report: Counter accessories sold in the active environment.
 */
export function buildCounterAccessoriesReport({
  sales,
  saleItems,
  products,
  returnMovements = [],
  scopedUnitId,
  scopedUnitIds,
  authorizedUnitIds,
  organizationId,
  from,
  to,
  timeZone = "America/Sao_Paulo",
}: {
  sales: ReportCounterSale[];
  saleItems: ReportCounterSaleItem[];
  products: ReportProductCatalogItem[];
  returnMovements?: ReportReturnMovement[];
  scopedUnitId?: string;
  scopedUnitIds?: string[];
  authorizedUnitIds?: string[];
  organizationId?: string;
  from?: string;
  to?: string;
  timeZone?: string;
}): CounterAccessoriesReport {
  const targetUnitIds = scopedUnitId
    ? [scopedUnitId]
    : scopedUnitIds && scopedUnitIds.length > 0
      ? scopedUnitIds
      : authorizedUnitIds && authorizedUnitIds.length > 0
        ? authorizedUnitIds
        : [];

  const productsById = new Map<string, ReportProductCatalogItem>();
  for (const product of products) {
    if (organizationId && product.organization_id && product.organization_id !== organizationId) continue;
    if (targetUnitIds.length > 0 && product.business_unit_id && !targetUnitIds.includes(product.business_unit_id)) continue;
    productsById.set(product.id, product);
  }

  const validSalesById = new Map<string, ReportCounterSale>();
  for (const sale of sales) {
    if (sale.status !== "COMPLETED") continue;
    if (targetUnitIds.length > 0 && !targetUnitIds.includes(sale.business_unit_id)) continue;
    if (organizationId && sale.organization_id && sale.organization_id !== organizationId) continue;
    if (!isDateInPeriod(sale.created_at, from, to, timeZone)) continue;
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

  const returnsBySaleAndProduct = buildReturnLookup(returnMovements, "SALE", targetUnitIds, organizationId);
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
    .sort(
      (a, b) =>
        b.netQuantity - a.netQuantity ||
        b.netAmount - a.netAmount ||
        a.productName.localeCompare(b.productName, "pt-BR"),
    );

  const totalQuantity = roundQuantity(rows.reduce((sum, row) => sum + row.netQuantity, 0));
  const totalAmount = roundMoney(rows.reduce((sum, row) => sum + row.netAmount, 0));

  return { rows, totalQuantity, totalAmount };
}

/**
 * Report: Replenishment Ranking for the active environment.
 * Shows net units sold in period, current balance ("Saldo atual"), and minimum stock.
 */
export function buildReplenishmentRankingReport({
  sales = [],
  saleItems = [],
  onlineOrders = [],
  onlineOrderItems = [],
  products,
  returnMovements = [],
  scopedUnitId,
  unit,
  organizationId,
  from,
  to,
  timeZone = "America/Sao_Paulo",
}: {
  sales?: ReportCounterSale[];
  saleItems?: ReportCounterSaleItem[];
  onlineOrders?: ReportOnlineOrder[];
  onlineOrderItems?: ReportOnlineOrderItem[];
  products: ReportProductCatalogItem[];
  returnMovements?: ReportReturnMovement[];
  scopedUnitId?: string;
  unit?: ReportUnit;
  organizationId?: string;
  from?: string;
  to?: string;
  timeZone?: string;
}): ReplenishmentRankingReport {
  const activeUnitId = scopedUnitId || unit?.id || "";

  const productsById = new Map<string, ReportProductCatalogItem>();
  for (const product of products) {
    if (organizationId && product.organization_id && product.organization_id !== organizationId) continue;
    if (activeUnitId && product.business_unit_id && product.business_unit_id !== activeUnitId) continue;
    productsById.set(product.id, product);
  }

  const aggregated = new Map<
    string,
    {
      productId: string;
      productName: string;
      sku: string;
      isAccessory: boolean;
      netQuantity: number;
      netQuantitySold: number;
      currentStock: number;
      minimumStock: number | null;
      totalAmount: number;
    }
  >();

  function accumulateProductLine({
    productId,
    fallbackName,
    fallbackSku,
    netQty,
    netAmount,
  }: {
    productId: string;
    fallbackName?: string | null;
    fallbackSku?: string | null;
    netQty: number;
    netAmount: number;
  }) {
    if (netQty <= 0) return;
    const catalogProduct = productsById.get(productId);
    if (!catalogProduct && products.length > 0) return;

    const existing = aggregated.get(productId) ?? {
      productId,
      productName: catalogProduct?.name || fallbackName || "Produto",
      sku: catalogProduct?.sku || fallbackSku || "Sem SKU",
      isAccessory: Boolean(catalogProduct?.is_accessory),
      netQuantity: 0,
      netQuantitySold: 0,
      currentStock: Number(catalogProduct?.current_stock ?? 0),
      minimumStock:
        catalogProduct?.minimum_stock !== undefined && catalogProduct?.minimum_stock !== null
          ? Number(catalogProduct.minimum_stock)
          : null,
      totalAmount: 0,
    };

    existing.netQuantity = roundQuantity(existing.netQuantity + netQty);
    existing.netQuantitySold = existing.netQuantity;
    existing.totalAmount = roundMoney(existing.totalAmount + netAmount);
    aggregated.set(productId, existing);
  }

  // 1. Counter sales (PDV)
  const validSalesById = new Map<string, ReportCounterSale>();
  for (const sale of sales) {
    if (sale.status !== "COMPLETED") continue;
    if (activeUnitId && sale.business_unit_id !== activeUnitId) continue;
    if (organizationId && sale.organization_id && sale.organization_id !== organizationId) continue;
    if (!isDateInPeriod(sale.created_at, from, to, timeZone)) continue;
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

  const saleReturns = buildReturnLookup(returnMovements, "SALE", activeUnitId, organizationId);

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

      accumulateProductLine({
        productId: evaluated.item.product_id,
        fallbackName: evaluated.item.product_name,
        fallbackSku: evaluated.item.sku,
        netQty,
        netAmount,
      });
    }
  }

  // 2. Online / Delivery orders
  if (unit?.type !== "TECHNICAL_ASSISTANCE") {
    const validOrdersById = new Map<string, ReportOnlineOrder>();
    for (const order of onlineOrders) {
      if (activeUnitId && order.business_unit_id !== activeUnitId) continue;
      if (order.status !== "DELIVERED") continue;
      if (organizationId && order.organization_id && order.organization_id !== organizationId) continue;
      const effectiveDate = order.delivered_at;
      if (!effectiveDate || !isDateInPeriod(effectiveDate, from, to, timeZone)) continue;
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

    const orderReturns = buildReturnLookup(returnMovements, "ONLINE_ORDER", activeUnitId, organizationId);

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

        accumulateProductLine({
          productId: evaluated.item.product_id,
          fallbackName: evaluated.item.product_name,
          fallbackSku: evaluated.item.sku,
          netQty,
          netAmount,
        });
      }
    }
  }

  // Sort by netQuantity DESC, totalAmount DESC, name ASC (tiebreak)
  const rows: ReplenishmentRankingRow[] = [...aggregated.values()]
    .filter((row) => row.netQuantity > 0)
    .sort(
      (a, b) =>
        b.netQuantity - a.netQuantity ||
        b.totalAmount - a.totalAmount ||
        a.productName.localeCompare(b.productName, "pt-BR"),
    )
    .map((row, index) => ({
      ...row,
      rank: index + 1,
    }));

  const totalQuantity = roundQuantity(rows.reduce((sum, row) => sum + row.netQuantity, 0));
  const totalAmount = roundMoney(rows.reduce((sum, row) => sum + row.totalAmount, 0));

  return {
    rows,
    totalQuantity,
    totalAmount,
  };
}

const ACTIVE_COMMERCIAL_ORDER_STATUSES = new Set([
  "CONFIRMED",
  "PREPARING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
]);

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
  timeZone = "America/Sao_Paulo",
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
  timeZone?: string;
}): TopSellingProductsReport {
  const authorizedUnits = units.filter(
    (unit) => !organizationId || !unit.organization_id || unit.organization_id === organizationId,
  );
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
    if (!isDateInPeriod(sale.created_at, from, to, timeZone)) continue;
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

  const saleReturns = buildReturnLookup(returnMovements, "SALE", Array.from(allowedUnits), organizationId);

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
    if (!isDateInPeriod(referenceDate, from, to, timeZone)) continue;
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

  const orderReturns = buildReturnLookup(returnMovements, "ONLINE_ORDER", Array.from(allowedUnits), organizationId);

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

function resolveAllowedUnitSet(authorizedUnitIds: string[], scopedUnitIds?: string[]): Set<string> {
  const authorizedSet = new Set(authorizedUnitIds);
  if (!scopedUnitIds) return authorizedSet;
  return new Set(scopedUnitIds.filter((id) => authorizedSet.has(id)));
}

// Helpers
function computeLineAfterItemDiscount(item: {
  quantity: number | string;
  unit_price: number | string;
  discount?: number | string | null;
  total?: number | string | null;
}): number {
  if (item.total !== undefined && item.total !== null) {
    return Math.max(0, Number(item.total) || 0);
  }
  const gross = (Number(item.quantity) || 0) * (Number(item.unit_price) || 0);
  const discount = Math.max(0, Number(item.discount ?? 0) || 0);
  return Math.max(0, roundMoney(gross - discount));
}

function allocateDiscountsAcrossLines<T>(
  lines: Array<{ item: T; quantity: number; baseAmount: number }>,
  globalDiscount: number,
): Array<{ item: T; quantity: number; baseAmount: number; netAmount: number }> {
  const sumBase = lines.reduce((acc, line) => acc + line.baseAmount, 0);
  const effectiveDiscount = Math.min(sumBase, Math.max(0, globalDiscount));

  if (effectiveDiscount <= 0 || sumBase <= 0) {
    return lines.map((line) => ({
      ...line,
      netAmount: roundMoney(line.baseAmount),
    }));
  }

  let allocatedTotal = 0;
  const result: Array<{ item: T; quantity: number; baseAmount: number; netAmount: number }> = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (index === lines.length - 1) {
      const remainingDiscount = roundMoney(effectiveDiscount - allocatedTotal);
      const net = Math.max(0, roundMoney(line.baseAmount - remainingDiscount));
      result.push({ ...line, netAmount: net });
    } else {
      const lineProportion = line.baseAmount / sumBase;
      const lineDiscount = roundMoney(effectiveDiscount * lineProportion);
      allocatedTotal = roundMoney(allocatedTotal + lineDiscount);
      const net = Math.max(0, roundMoney(line.baseAmount - lineDiscount));
      result.push({ ...line, netAmount: net });
    }
  }

  return result;
}

function buildReturnLookup(
  returnMovements: ReportReturnMovement[],
  expectedRefType: string,
  targetUnitIdOrIds?: string | string[],
  organizationId?: string,
): Map<string, number> {
  const map = new Map<string, number>();
  const targetIds = Array.isArray(targetUnitIdOrIds)
    ? targetUnitIdOrIds
    : targetUnitIdOrIds
      ? [targetUnitIdOrIds]
      : [];

  for (const movement of returnMovements) {
    if (organizationId && movement.organization_id && movement.organization_id !== organizationId) continue;
    if (targetIds.length > 0 && !targetIds.includes(movement.business_unit_id)) continue;
    if (movement.reference_type !== expectedRefType) continue;
    if (!movement.reference_id || !movement.product_id) continue;

    const key = `${movement.reference_id}:${movement.product_id}`;
    const qty = Math.max(0, Number(movement.quantity) || 0);
    map.set(key, roundQuantity((map.get(key) ?? 0) + qty));
  }
  return map;
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function roundQuantity(value: number): number {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/**
 * Attaches the most recent billing timestamp (changed_at) from status history to each service order.
 */
export function attachBillingDates<T extends ReportServiceOrder>(
  serviceOrders: ReadonlyArray<T>,
  historyRows: ReadonlyArray<ReportServiceOrderStatusHistory>,
): Array<T & { history_billed_at: string | null }> {
  const latestByOrderId = new Map<string, { timestamp: number; iso: string }>();

  for (const row of historyRows) {
    const timestamp = Date.parse(row.changed_at);
    if (Number.isNaN(timestamp)) continue;

    const current = latestByOrderId.get(row.service_order_id);
    if (!current || timestamp > current.timestamp) {
      latestByOrderId.set(row.service_order_id, {
        timestamp,
        iso: row.changed_at,
      });
    }
  }

  return serviceOrders.map((order) => ({
    ...order,
    history_billed_at: latestByOrderId.get(order.id)?.iso ?? order.history_billed_at ?? null,
  }));
}

/**
 * Splits an array of IDs into chunks of the given maximum size.
 */
export function chunkIds(ids: ReadonlyArray<string>, chunkSize = 200): string[][] {
  if (chunkSize <= 0 || ids.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += chunkSize) {
    chunks.push(ids.slice(i, i + chunkSize));
  }
  return chunks;
}

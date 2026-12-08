export function reaisToCents(value: number | string | null | undefined): number {
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return 0;
    return Math.round(value * 100);
  }
  if (typeof value === "string") {
    const cleaned = value.trim().replace(/\s+/g, "");
    if (!cleaned) return 0;
    const normalized = cleaned.includes(",")
      ? cleaned.replace(/\./g, "").replace(",", ".")
      : cleaned;
    const parsed = Number(normalized);
    if (!Number.isFinite(parsed)) return 0;
    return Math.round(parsed * 100);
  }
  return 0;
}

export function centsToReais(cents: number): number {
  return Math.round(cents) / 100;
}

export function formatCentsBrl(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(centsToReais(cents));
}

export function calculateItemTotalCents(input: {
  quantity: number;
  unitPriceCents: number;
  discountCents?: number;
}): number {
  const qty = Number.isFinite(input.quantity) && input.quantity > 0 ? input.quantity : 0;
  const unitCents = Number.isFinite(input.unitPriceCents) ? Math.round(input.unitPriceCents) : 0;
  const discountCents = Number.isFinite(input.discountCents) ? Math.round(input.discountCents ?? 0) : 0;
  const gross = Math.round(qty * unitCents);
  return Math.max(0, gross - Math.max(0, discountCents));
}

export function calculateReceiptTotals(input: {
  items: ReadonlyArray<{ quantity: number; unitPriceCents: number; discountCents?: number }>;
  discountCents: number;
  payments: ReadonlyArray<{ method: string; amountCents: number }>;
  cashReceivedCents?: number;
}) {
  const subtotalCents = input.items.reduce(
    (acc, item) => acc + calculateItemTotalCents(item),
    0,
  );
  const safeDiscountCents = Math.max(0, Math.round(input.discountCents || 0));
  const totalCents = Math.max(0, subtotalCents - safeDiscountCents);
  const paymentsTotalCents = input.payments.reduce(
    (acc, p) => acc + Math.max(0, Math.round(p.amountCents || 0)),
    0,
  );
  const remainingCents = totalCents - paymentsTotalCents;

  const cashPaymentCents = input.payments
    .filter((p) => p.method === "CASH")
    .reduce((acc, p) => acc + Math.max(0, Math.round(p.amountCents || 0)), 0);

  const received = Math.max(0, Math.round(input.cashReceivedCents || 0));
  const changeCents = cashPaymentCents > 0 && received > cashPaymentCents ? received - cashPaymentCents : 0;

  return {
    subtotalCents,
    discountCents: safeDiscountCents,
    totalCents,
    paymentsTotalCents,
    remainingCents,
    changeCents,
    isBalanced: totalCents > 0 && paymentsTotalCents === totalCents,
  };
}

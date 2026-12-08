import { describe, expect, it } from "vitest";
import {
  calculateItemTotalCents,
  calculateReceiptTotals,
  centsToReais,
  formatCentsBrl,
  reaisToCents,
} from "./receipt-math";

describe("receipt-math", () => {
  it("converts reais to integer cents without floating-point drift", () => {
    expect(reaisToCents(19.9)).toBe(1990);
    expect(reaisToCents("1.250,50")).toBe(125050);
    expect(reaisToCents("650.00")).toBe(65000);
    expect(centsToReais(65000)).toBe(650);
    expect(formatCentsBrl(65000).replace(/\u00a0/g, " ")).toBe("R$ 650,00");
  });

  it("calculates item and receipt totals and change in cents", () => {
    expect(calculateItemTotalCents({ quantity: 2, unitPriceCents: 1999, discountCents: 98 })).toBe(3900);

    const totals = calculateReceiptTotals({
      items: [
        { quantity: 1, unitPriceCents: 65000 },
        { quantity: 2, unitPriceCents: 2500 },
      ],
      discountCents: 5000,
      payments: [{ method: "CASH", amountCents: 65000 }],
      cashReceivedCents: 70000,
    });

    expect(totals.subtotalCents).toBe(70000);
    expect(totals.totalCents).toBe(65000);
    expect(totals.paymentsTotalCents).toBe(65000);
    expect(totals.remainingCents).toBe(0);
    expect(totals.changeCents).toBe(5000);
    expect(totals.isBalanced).toBe(true);
  });
});

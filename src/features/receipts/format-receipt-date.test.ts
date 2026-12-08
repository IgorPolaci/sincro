import { describe, expect, it } from "vitest";
import { formatReceiptDatePtBr, formatShortDateBr } from "./format-receipt-date";

describe("format-receipt-date", () => {
  it("formats YYYY-MM-DD in uppercase pt-BR without timezone shift", () => {
    expect(formatReceiptDatePtBr("2025-09-18")).toBe("18 DE SETEMBRO DE 2025");
    expect(formatReceiptDatePtBr("2026-01-05")).toBe("5 DE JANEIRO DE 2026");
  });

  it("formats short date without timezone shift", () => {
    expect(formatShortDateBr("2025-09-18")).toBe("18/09/2025");
  });
});

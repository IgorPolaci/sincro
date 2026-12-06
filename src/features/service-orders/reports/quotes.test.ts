import { describe, expect, it } from "vitest";
import { computeQuoteConversion, parseRefusalReason } from "./quotes";

describe("quotes conversion report", () => {
  const range = {
    start: new Date("2026-12-01T03:00:00.000Z"),
    end: new Date("2027-01-01T02:59:59.999Z"),
  };

  it("extrai motivo de recusa com fallback", () => {
    expect(parseRefusalReason("Recusa: Preço alto")).toBe("Preço alto");
    expect(parseRefusalReason("Recusa: Sem interesse — achou caro")).toBe("Sem interesse");
    expect(parseRefusalReason("Cancelamento manual")).toBe("Cancelamento manual");
    expect(parseRefusalReason(null)).toBe("Não informado");
    expect(parseRefusalReason("Recusa:   ")).toBe("Não informado");
  });

  it("garante soma aprovados + recusados + pendentes = enviados e deduplica O.S.", () => {
    const result = computeQuoteConversion(
      [
        {
          id: "os1",
          number: "OS-1",
          assigned_technician_id: "t1",
          technician_name: "Ana",
          approval_requested_at: "2026-12-02T12:00:00Z",
          approved_at: "2026-12-02T18:00:00Z", // 6h decisão
          cancelled_at: null,
          cancellation_reason: null,
          total: 300,
        },
        // Duplicata simulando reabertura não deve contar duas vezes
        {
          id: "os1",
          number: "OS-1",
          assigned_technician_id: "t1",
          technician_name: "Ana",
          approval_requested_at: "2026-12-02T12:00:00Z",
          approved_at: "2026-12-02T18:00:00Z",
          cancelled_at: null,
          cancellation_reason: null,
          total: 300,
        },
        {
          id: "os2",
          number: "OS-2",
          assigned_technician_id: "t1",
          technician_name: "Ana",
          approval_requested_at: "2026-12-03T12:00:00Z",
          approved_at: null,
          cancelled_at: "2026-12-04T12:00:00Z", // 24h decisão
          cancellation_reason: "Recusa: Preço alto",
          total: 500,
        },
        {
          id: "os3",
          number: "OS-3",
          assigned_technician_id: null,
          technician_name: null,
          approval_requested_at: "2026-12-05T12:00:00Z",
          approved_at: null,
          cancelled_at: null,
          cancellation_reason: null,
          total: 120,
        },
      ],
      range,
    );

    expect(result.sent).toBe(3);
    expect(result.approved + result.refused + result.pending).toBe(result.sent);
    expect(result.approved).toBe(1);
    expect(result.refused).toBe(1);
    expect(result.pending).toBe(1);
    expect(result.conversionRatePct).toBeCloseTo(33.33, 1);
    expect(result.avgDecisionHours).toBeCloseTo(15, 4);
    expect(result.avgApprovedTicket).toBe(300);
    expect(result.avgRefusedTicket).toBe(500);
    expect(result.lostRevenueTotal).toBe(500);
    expect(result.refusalReasons[0]).toMatchObject({ reason: "Preço alto", count: 1, pct: 100 });
    expect(result.byValueBucket.find((b) => b.id === "ate_150")?.sent).toBe(1);
    expect(result.byValueBucket.find((b) => b.id === "150_400")?.approved).toBe(1);
    expect(result.byValueBucket.find((b) => b.id === "acima_400")?.refused).toBe(1);
  });
});

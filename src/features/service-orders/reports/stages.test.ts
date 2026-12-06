import { describe, expect, it } from "vitest";
import { getSlowestInStage, summarizeStages } from "./stages";

describe("summarizeStages", () => {
  it("lida com lista vazia sem erros ou NaN", () => {
    const result = summarizeStages([]);
    expect(result.totalPassages).toBe(0);
    expect(result.totalOpenPassages).toBe(0);
    expect(result.bottleneckId).toBeNull();
    expect(result.stages.every((s) => s.avgHours === 0 && s.medianHours === 0 && s.p90Hours === 0)).toBe(true);
  });

  it("calcula média, mediana, P90, passagens em aberto e gargalo", () => {
    const result = summarizeStages([
      {
        service_order_id: "os1",
        status_id: "s1",
        status_code: "AGUARDANDO_PECA",
        assigned_technician_id: "t1",
        entered_at: "2026-12-01T10:00:00Z",
        left_at: "2026-12-01T20:00:00Z",
        seconds: 10 * 3600,
      },
      {
        service_order_id: "os2",
        status_id: "s1",
        status_code: "AGUARDANDO_PECA",
        assigned_technician_id: "t1",
        entered_at: "2026-12-02T10:00:00Z",
        left_at: "2026-12-03T10:00:00Z",
        seconds: 24 * 3600,
      },
      {
        service_order_id: "os3",
        status_id: "s1",
        status_code: "AGUARDANDO_PECA",
        assigned_technician_id: "t1",
        entered_at: "2026-12-03T10:00:00Z",
        left_at: null, // passagem em aberto
        seconds: 50 * 3600,
      },
      {
        service_order_id: "os1",
        status_id: "s2",
        status_code: "EM_ORCAMENTO",
        assigned_technician_id: "t1",
        entered_at: "2026-12-01T08:00:00Z",
        left_at: "2026-12-01T10:00:00Z",
        seconds: 2 * 3600,
      },
      {
        service_order_id: "os1",
        status_id: "s3",
        status_code: "FATURADO", // terminal ignorado na soma das etapas
        assigned_technician_id: "t1",
        entered_at: "2026-12-05T10:00:00Z",
        left_at: null,
        seconds: 999 * 3600,
      },
    ]);

    const partsStage = result.stages.find((s) => s.id === "aguardando_peca")!;
    expect(partsStage.passages).toBe(3);
    expect(partsStage.openPassages).toBe(1);
    expect(partsStage.avgHours).toBeCloseTo((10 + 24 + 50) / 3, 4);
    expect(partsStage.medianHours).toBeCloseTo(24, 4);
    expect(partsStage.p90Hours).toBeCloseTo(50, 4);
    expect(partsStage.isBottleneck).toBe(true);
    expect(result.bottleneckId).toBe("aguardando_peca");
    expect(result.totalPassages).toBe(4);
    expect(result.totalOpenPassages).toBe(1);

    const slowest = getSlowestInStage(
      [
        {
          service_order_id: "os1",
          status_id: "s1",
          status_code: "AGUARDANDO_PECA",
          assigned_technician_id: null,
          entered_at: "2026-12-01T10:00:00Z",
          left_at: null,
          seconds: 3600,
        },
        {
          service_order_id: "os2",
          status_id: "s1",
          status_code: "AGUARDANDO_PECA",
          assigned_technician_id: null,
          entered_at: "2026-12-01T10:00:00Z",
          left_at: null,
          seconds: 7200,
        },
      ],
      "aguardando_peca",
    );
    expect(slowest.map((s) => s.serviceOrderId)).toEqual(["os2", "os1"]);
  });
});

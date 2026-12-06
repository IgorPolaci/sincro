import { describe, expect, it } from "vitest";
import { computeOnTime } from "./on-time";

describe("computeOnTime", () => {
  const range = {
    start: new Date("2026-12-01T03:00:00.000Z"),
    end: new Date("2027-01-01T02:59:59.999Z"),
  };

  it("retorna zeros e nulls sem divisão por zero quando período está vazio", () => {
    const result = computeOnTime([], range);
    expect(result.deliveredCount).toBe(0);
    expect(result.withDeadlineCount).toBe(0);
    expect(result.withoutDeadlineCount).toBe(0);
    expect(result.onTimePct).toBeNull();
    expect(result.avgLateDays).toBeNull();
    expect(result.weekly).toEqual([]);
    expect(result.byTechnician).toEqual([]);
    expect(result.topLateOrders).toEqual([]);
  });

  it("calcula pontualidade, semanas ISO, ranking de técnicos e top atrasos", () => {
    const result = computeOnTime(
      [
        {
          id: "1",
          number: "OS-1",
          equipment_name: "iPhone 13",
          customer_name: "Ana",
          assigned_technician_id: "t1",
          technician_name: "Carlos",
          delivered_at: "2026-12-02T15:00:00Z", // W49
          estimated_delivery_at: "2026-12-02T18:00:00Z", // no prazo
        },
        {
          id: "2",
          number: "OS-2",
          equipment_name: "Galaxy S23",
          customer_name: "Bruno",
          assigned_technician_id: "t1",
          technician_name: "Carlos",
          delivered_at: "2026-12-10T15:00:00Z", // W50
          estimated_delivery_at: "2026-12-08T15:00:00Z", // 2d atraso
        },
        {
          id: "3",
          number: "OS-3",
          equipment_name: "Moto G",
          customer_name: "Clara",
          assigned_technician_id: null,
          technician_name: null,
          delivered_at: "2026-12-11T15:00:00Z", // W50
          estimated_delivery_at: "2026-12-07T15:00:00Z", // 4d atraso
        },
        {
          id: "4",
          number: "OS-4",
          equipment_name: "Notebook",
          customer_name: "Diego",
          assigned_technician_id: "t1",
          technician_name: "Carlos",
          delivered_at: "2026-12-12T15:00:00Z", // W50 sem prazo
          estimated_delivery_at: null,
        },
        {
          id: "5",
          number: "OS-5",
          equipment_name: "Fora do período",
          customer_name: "Eva",
          assigned_technician_id: "t1",
          technician_name: "Carlos",
          delivered_at: "2026-11-30T15:00:00Z",
          estimated_delivery_at: "2026-11-29T15:00:00Z",
        },
      ],
      range,
    );

    expect(result.deliveredCount).toBe(4);
    expect(result.withDeadlineCount).toBe(3);
    expect(result.withoutDeadlineCount).toBe(1);
    expect(result.onTimeCount).toBe(1);
    expect(result.lateCount).toBe(2);
    expect(result.onTimePct).toBeCloseTo(33.33, 1);
    expect(result.avgLateDays).toBeCloseTo(3, 4);

    expect(result.weekly).toHaveLength(2);
    expect(result.weekly[0]).toMatchObject({ key: "2026-W49", onTime: 1, late: 0 });
    expect(result.weekly[1]).toMatchObject({ key: "2026-W50", onTime: 0, late: 2, withoutDeadline: 1 });

    expect(result.byTechnician[0]).toMatchObject({
      technicianId: "t1",
      deliveredCount: 3,
      onTimePct: 50,
      avgLateDays: 2,
    });
    expect(result.byTechnician[1]).toMatchObject({
      technicianId: null,
      name: "Sem técnico",
      deliveredCount: 1,
      onTimePct: 0,
      avgLateDays: 4,
    });

    expect(result.topLateOrders.map((o) => o.id)).toEqual(["3", "2"]);
  });
});

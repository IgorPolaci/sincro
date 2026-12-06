import { describe, expect, it } from "vitest";
import { classifyDefect, computeWarrantyRate } from "./warranty";

describe("warranty report", () => {
  it("retorna null na taxa quando denominador é zero", () => {
    const result = computeWarrantyRate({
      deliveredOriginals: [],
      warrantyChildren: [],
      services: [],
    });
    expect(result.deliveredOriginalsCount).toBe(0);
    expect(result.returnRatePct).toBeNull();
    expect(result.avgDaysToReturn).toBeNull();
  });

  it("atribui retorno ao técnico da O.S. original, calcula serviço e classifica defeito", () => {
    const result = computeWarrantyRate({
      deliveredOriginals: [
        {
          id: "orig-1",
          number: "OS-10",
          assigned_technician_id: "tech-orig",
          technician_name: "Marcos Original",
          delivered_at: "2026-11-01T15:00:00Z",
        },
        {
          id: "orig-2",
          number: "OS-11",
          assigned_technician_id: "tech-other",
          technician_name: "Paulo",
          delivered_at: "2026-11-02T15:00:00Z",
        },
      ],
      warrantyChildren: [
        {
          id: "child-1",
          number: "OS-25",
          warranty_reference_id: "orig-1",
          is_warranty: true,
          reported_defect: "Touch da tela voltou a falhar",
          created_at: "2026-11-11T15:00:00Z", // 10 dias após entrega
        },
      ],
      services: [
        { service_order_id: "orig-1", description: "Troca de tela" },
        { service_order_id: "orig-2", description: "Troca de bateria" },
      ],
    });

    expect(result.deliveredOriginalsCount).toBe(2);
    expect(result.cohortReturnedCount).toBe(1);
    expect(result.returnRatePct).toBeCloseTo(50, 4);
    expect(result.avgDaysToReturn).toBeCloseTo(10, 4);

    expect(result.byOriginalTechnician[0]).toMatchObject({
      technicianId: "tech-orig",
      name: "Marcos Original",
      delivered: 1,
      returned: 1,
      returnRatePct: 100,
    });
    expect(result.byService[0]).toMatchObject({
      description: "Troca de tela",
      executed: 1,
      returned: 1,
      returnRatePct: 100,
    });
    expect(result.byReason[0]).toMatchObject({
      id: "tela",
      count: 1,
      pct: 100,
    });

    expect(classifyDefect("Bateria inchada").id).toBe("bateria");
    expect(classifyDefect("Solicitou limpeza geral").id).toBe("outros");
  });
});

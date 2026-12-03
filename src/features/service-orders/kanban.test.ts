import { describe, expect, it } from "vitest";
import {
  groupOrdersByStatus,
  isBlockedBoardTarget,
  mergeUniqueOrders,
  sortOrdersForColumn,
  type KanbanOrder,
  type KanbanStatus,
} from "./board-utils";

describe("Kanban de Ordens de Serviço (funções reais)", () => {
  const statuses: KanbanStatus[] = [
    { id: "st-1", code: "ORCAMENTO_PENDENTE", name: "Orçamento", color: "slate", position: 10, is_final: false },
    { id: "st-2", code: "EM_DIAGNOSTICO", name: "Em Diagnóstico", color: "amber", position: 20, is_final: false },
    { id: "st-3", code: "AGUARDANDO_APROVACAO", name: "Aguardando Aprovação", color: "violet", position: 30, is_final: false },
    { id: "st-4", code: "EM_REPARO", name: "Em Reparo", color: "blue", position: 40, is_final: false },
    { id: "st-5", code: "AGUARDANDO_RETIRADA", name: "Aguardando Retirada", color: "emerald", position: 50, is_final: false },
    { id: "st-6", code: "FATURADO", name: "Faturado", color: "cyan", position: 60, is_final: true },
  ];

  const baseOrder = (overrides: Partial<KanbanOrder>): KanbanOrder => ({
    id: "os-base",
    number: "OS-00001",
    equipment_name: "iPhone 12",
    imei: null,
    total: 350,
    created_at: "2026-11-20T10:00:00Z",
    status_id: "st-1",
    status_code: "ORCAMENTO_PENDENTE",
    status_entered_at: "2026-11-20T10:00:00Z",
    customer_name: "Carlos Santos",
    customer_document: "123.456.789-00",
    assigned_technician_id: null,
    assigned_technician_name: "Ana Costa",
    ...overrides,
  });

  it("inicializa todas as colunas configuradas e agrupa ordens corretamente", () => {
    const orders: KanbanOrder[] = [
      baseOrder({ id: "os-101", number: "OS-00101", status_code: "ORCAMENTO_PENDENTE" }),
    ];

    const grouped = groupOrdersByStatus(statuses, orders);

    expect(Object.keys(grouped)).toEqual([
      "ORCAMENTO_PENDENTE",
      "EM_DIAGNOSTICO",
      "AGUARDANDO_APROVACAO",
      "EM_REPARO",
      "AGUARDANDO_RETIRADA",
      "FATURADO",
    ]);
    expect(grouped.ORCAMENTO_PENDENTE).toHaveLength(1);
    expect(grouped.ORCAMENTO_PENDENTE[0]?.number).toBe("OS-00101");
    expect(grouped.EM_DIAGNOSTICO).toHaveLength(0);
  });

  it("prioriza a entrada mais antiga na coluna Aguardando retirada", () => {
    const orders: KanbanOrder[] = [
      baseOrder({
        id: "os-new",
        number: "OS-00201",
        status_id: "st-5",
        status_code: "AGUARDANDO_RETIRADA",
        created_at: "2026-11-22T08:00:00Z",
      }),
      baseOrder({
        id: "os-oldest",
        number: "OS-00150",
        status_id: "st-5",
        status_code: "AGUARDANDO_RETIRADA",
        created_at: "2026-11-10T08:00:00Z",
      }),
      baseOrder({
        id: "os-middle",
        number: "OS-00180",
        status_id: "st-5",
        status_code: "AGUARDANDO_RETIRADA",
        created_at: "2026-11-15T08:00:00Z",
      }),
    ];

    const grouped = groupOrdersByStatus(statuses, orders);
    const waiting = grouped.AGUARDANDO_RETIRADA ?? [];

    expect(waiting.map((o) => o.id)).toEqual(["os-oldest", "os-middle", "os-new"]);

    const repairSorted = sortOrdersForColumn("EM_REPARO", orders);
    expect(repairSorted.map((o) => o.id)).toEqual(["os-new", "os-middle", "os-oldest"]);
  });

  it("identifica colunas bloqueadas para arraste no quadro e mescla páginas sem duplicar cards", () => {
    expect(isBlockedBoardTarget("FATURADO")).toBe(true);
    expect(isBlockedBoardTarget("ESTORNADO")).toBe(true);
    expect(isBlockedBoardTarget("CANCELADO")).toBe(false);
    expect(isBlockedBoardTarget("EM_REPARO")).toBe(false);

    const page1 = [baseOrder({ id: "os-1", number: "OS-1" }), baseOrder({ id: "os-2", number: "OS-2" })];
    const page2 = [baseOrder({ id: "os-2", number: "OS-2", total: 400 }), baseOrder({ id: "os-3", number: "OS-3" })];
    const merged = mergeUniqueOrders(page1, page2);

    expect(merged).toHaveLength(3);
    expect(merged.map((o) => o.id)).toEqual(["os-1", "os-2", "os-3"]);
    expect(merged[1]?.total).toBe(400);
  });
});

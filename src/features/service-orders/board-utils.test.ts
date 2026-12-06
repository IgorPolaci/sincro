import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BOARD_VIEW_STORAGE_KEY,
  buildBoardHref,
  getInitials,
  getStatusColorStyle,
  groupOrdersByStatus,
  hasDuplicateActiveStatusName,
  isProtectedStatusCode,
  reorderStatusIds,
  resolveBoardView,
  slugifyStatusCode,
  sortOrdersForColumn,
  type KanbanOrder,
  type KanbanStatus,
} from "./board-utils";
import { ViewToggle } from "./view-toggle";

const { mockReplace } = vi.hoisted(() => ({
  mockReplace: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace }),
}));

describe("board-utils", () => {
  it("gera slug e code CUSTOM_ único evitando colisão", () => {
    expect(slugifyStatusCode("Aguardando Peça")).toBe("CUSTOM_AGUARDANDO_PECA");
    expect(slugifyStatusCode("Revisão Técnica!", ["CUSTOM_REVISAO_TECNICA"])).toBe(
      "CUSTOM_REVISAO_TECNICA_2",
    );
    expect(
      slugifyStatusCode("Revisão Técnica!", [
        "CUSTOM_REVISAO_TECNICA",
        "CUSTOM_REVISAO_TECNICA_2",
      ]),
    ).toBe("CUSTOM_REVISAO_TECNICA_3");
  });

  it("detecta nome duplicado apenas entre colunas ativas sem diferenciar maiúsculas", () => {
    const statuses: KanbanStatus[] = [
      { id: "1", code: "ORCAMENTO_PENDENTE", name: "Orçamento", color: "slate", position: 10, is_final: false, active: true },
      { id: "2", code: "CUSTOM_TESTE", name: "Aguardando Peça", color: "amber", position: 20, is_final: false, active: true },
      { id: "3", code: "CUSTOM_OCULTA", name: "Terceirizado", color: "blue", position: 30, is_final: false, active: false },
    ];

    expect(hasDuplicateActiveStatusName(statuses, "aguardando peça")).toBe(true);
    expect(hasDuplicateActiveStatusName(statuses, "aguardando peça", "2")).toBe(false);
    expect(hasDuplicateActiveStatusName(statuses, "Terceirizado")).toBe(false);
  });

  it("reordena IDs de colunas com segurança", () => {
    expect(reorderStatusIds(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(reorderStatusIds(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(reorderStatusIds(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
  });

  it("não bloqueia nenhuma coluna do Kanban como obrigatória", () => {
    expect(isProtectedStatusCode("ORCAMENTO_PENDENTE")).toBe(false);
    expect(isProtectedStatusCode("AGUARDANDO_RETIRADA")).toBe(false);
    expect(isProtectedStatusCode("FATURADO")).toBe(false);
    expect(isProtectedStatusCode("ESTORNADO")).toBe(false);
    expect(isProtectedStatusCode("CANCELADO")).toBe(false);
    expect(isProtectedStatusCode("FECHADO")).toBe(false);
    expect(isProtectedStatusCode("CUSTOM_AGUARDANDO_PECA")).toBe(false);
  });

  it("agrupa e ordena colunas corretamente e gera iniciais de técnico e paleta", () => {
    const statuses: KanbanStatus[] = [
      { id: "s1", code: "EM_REPARO", name: "Em Reparo", color: "blue", position: 10, is_final: false },
      { id: "s2", code: "AGUARDANDO_RETIRADA", name: "Retirada", color: "emerald", position: 20, is_final: false },
    ];
    const orders: KanbanOrder[] = [
      {
        id: "o1",
        number: "OS-1",
        equipment_name: "Pixel 8",
        imei: null,
        total: 100,
        created_at: "2026-11-01T10:00:00Z",
        status_id: "s2",
        status_code: "AGUARDANDO_RETIRADA",
        status_entered_at: "2026-11-01T10:00:00Z",
        customer_name: "Cliente A",
        customer_document: null,
        assigned_technician_id: null,
        assigned_technician_name: "João Pedro Silva",
      },
      {
        id: "o2",
        number: "OS-2",
        equipment_name: "Pixel 9",
        imei: null,
        total: 200,
        created_at: "2026-11-05T10:00:00Z",
        status_id: "s2",
        status_code: "AGUARDANDO_RETIRADA",
        status_entered_at: "2026-11-05T10:00:00Z",
        customer_name: "Cliente B",
        customer_document: null,
        assigned_technician_id: null,
        assigned_technician_name: null,
      },
    ];

    const grouped = groupOrdersByStatus(statuses, orders);
    expect(grouped.AGUARDANDO_RETIRADA.map((o) => o.id)).toEqual(["o1", "o2"]);
    expect(sortOrdersForColumn("EM_REPARO", orders).map((o) => o.id)).toEqual(["o2", "o1"]);
    expect(getInitials("João Pedro Silva")).toBe("JS");
    expect(getInitials(null)).toBe("--");
    expect(getStatusColorStyle("emerald").dotClass).toBe("bg-emerald-400");
    expect(getStatusColorStyle("desconhecida").dotClass).toBe("bg-slate-400");
  });

  it("resolve visualização padrão, param explícito, localStorage e URL preservando filtros", () => {
    expect(resolveBoardView(undefined, null)).toBe("kanban");
    expect(resolveBoardView(undefined, "list")).toBe("list");
    expect(resolveBoardView("kanban", "list")).toBe("kanban");
    expect(buildBoardHref({ view: "list", q: "iphone", status: "EM_REPARO", page: 2 })).toBe(
      "/ordens-de-servico?view=list&q=iphone&status=EM_REPARO&page=2",
    );
    expect(
      buildBoardHref({
        view: "list",
        grupo: "em_reparo",
        filtro: "late",
        tecnico: "11111111-1111-4111-8111-111111111111",
      }),
    ).toBe(
      "/ordens-de-servico?view=list&grupo=em_reparo&filtro=late&tecnico=11111111-1111-4111-8111-111111111111",
    );
  });
});

describe("ViewToggle", () => {
  beforeEach(() => {
    mockReplace.mockReset();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("renderiza Quadro/Lista preservando parâmetros de busca e filtro", () => {
    render(
      createElement(ViewToggle, {
        currentView: "list",
        hasExplicitViewParam: true,
        q: "358923",
        status: "EM_REPARO",
      }),
    );

    const quadroLink = screen.getByRole("link", { name: /Quadro/i });
    const listaLink = screen.getByRole("link", { name: /Lista/i });

    expect(quadroLink.getAttribute("href")).toBe(
      "/ordens-de-servico?view=kanban&q=358923&status=EM_REPARO",
    );
    expect(listaLink.getAttribute("href")).toBe(
      "/ordens-de-servico?view=list&q=358923&status=EM_REPARO",
    );
    expect(listaLink.getAttribute("aria-current")).toBe("page");
    expect(window.localStorage.getItem(BOARD_VIEW_STORAGE_KEY)).toBe("list");
  });

  it("aplica fallback de localStorage quando ?view= está ausente", () => {
    window.localStorage.setItem(BOARD_VIEW_STORAGE_KEY, "list");

    render(
      createElement(ViewToggle, {
        currentView: "kanban",
        hasExplicitViewParam: false,
        q: "maria",
      }),
    );

    expect(mockReplace).toHaveBeenCalledWith("/ordens-de-servico?view=list&q=maria");
  });
});

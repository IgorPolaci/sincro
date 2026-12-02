import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockBack, mockPush, mockPathname } = vi.hoisted(() => ({
  mockBack: vi.fn(),
  mockPush: vi.fn(),
  mockPathname: vi.fn(() => "/clientes/123"),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: mockBack, push: mockPush }),
  usePathname: () => mockPathname(),
}));

vi.mock("@/features/auth/actions", () => ({
  logout: vi.fn(),
}));

import { AppHeader } from "@/components/layouts/app-header";
import { BackButton, DashboardBackBar } from "./back-button";
import type { BusinessUnit } from "@/lib/business-units";

const techUnit: BusinessUnit = {
  id: "unit-tech",
  type: "TECHNICAL_ASSISTANCE",
  code: "ASSISTENCIA",
  name: "MH Informática e Celulares",
};

beforeEach(() => {
  mockBack.mockReset();
  mockPush.mockReset();
  mockPathname.mockReturnValue("/clientes/123");
});

afterEach(() => {
  cleanup();
});

describe("AppHeader dropdowns e navegação de volta", () => {
  it("fecha o menu do header ao selecionar uma opção, ao trocar de menu ou ao clicar fora", () => {
    render(<AppHeader name="Igor Polaci" organization="MH Informática e Celulares" currentUnit={techUnit} />);

    const atendimentoBtn = screen.getByRole("button", { name: /Atendimento/i });
    fireEvent.click(atendimentoBtn);

    const osLink = screen.getByRole("menuitem", { name: /Ordens de serviço/i });
    expect(osLink).toBeInTheDocument();

    fireEvent.click(osLink);
    expect(screen.queryByRole("menuitem", { name: /Ordens de serviço/i })).not.toBeInTheDocument();

    fireEvent.click(atendimentoBtn);
    expect(screen.getByRole("menuitem", { name: /Nova O\.S\./i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Operação/i }));
    expect(screen.queryByRole("menuitem", { name: /Nova O\.S\./i })).not.toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: /Estoque/i })).toBeInTheDocument();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menuitem", { name: /Estoque/i })).not.toBeInTheDocument();
  });

  it("exibe o botão Voltar nas telas do painel e oculta apenas na página de impressão", () => {
    const originalHistoryLength = window.history.length;
    Object.defineProperty(window.history, "length", { configurable: true, value: 3 });

    const { rerender } = render(<DashboardBackBar />);
    const backBtn = screen.getByRole("button", { name: "Voltar para a tela anterior" });
    fireEvent.click(backBtn);
    expect(mockBack).toHaveBeenCalledOnce();

    mockPathname.mockReturnValue("/ordens-de-servico/abc/imprimir");
    rerender(<DashboardBackBar />);
    expect(screen.queryByRole("button", { name: "Voltar para a tela anterior" })).not.toBeInTheDocument();

    Object.defineProperty(window.history, "length", { configurable: true, value: 1 });
    mockPathname.mockReturnValue("/clientes/123");
    rerender(<BackButton />);
    fireEvent.click(screen.getByRole("button", { name: "Voltar para a tela anterior" }));
    expect(mockPush).toHaveBeenCalledWith("/clientes");

    Object.defineProperty(window.history, "length", { configurable: true, value: originalHistoryLength });
  });
});

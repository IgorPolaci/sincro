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
import { BackButton } from "./back-button";
import { PageHeader } from "./page-header";
import type { BusinessUnit } from "@/lib/business-units";
import { ROLE_DEFAULT_PERMISSIONS } from "@/lib/permission-catalog";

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
    render(
      <AppHeader
        name="Igor Polaci"
        organization="MH Informática e Celulares"
        currentUnit={techUnit}
        permissions={ROLE_DEFAULT_PERMISSIONS.ADMIN}
      />,
    );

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

  it("integra o botão Voltar no PageHeader e usa router.back ou fallback da rota", () => {
    const originalHistoryLength = window.history.length;
    Object.defineProperty(window.history, "length", { configurable: true, value: 3 });

    const { rerender } = render(<PageHeader title="João Vitor Lima" description="Cliente" />);
    expect(screen.getByRole("heading", { name: "João Vitor Lima" })).toBeInTheDocument();
    const backBtn = screen.getByRole("button", { name: "Voltar para a tela anterior" });
    fireEvent.click(backBtn);
    expect(mockBack).toHaveBeenCalledOnce();

    Object.defineProperty(window.history, "length", { configurable: true, value: 1 });
    mockPathname.mockReturnValue("/clientes/123");
    rerender(<BackButton iconOnly />);
    fireEvent.click(screen.getByRole("button", { name: "Voltar para a tela anterior" }));
    expect(mockPush).toHaveBeenCalledWith("/clientes");

    Object.defineProperty(window.history, "length", { configurable: true, value: originalHistoryLength });
  });

  it("oculta grupos vazios, Gestão e Configurações para ATENDENTE e TECNICO mantendo Início", () => {
    const { rerender } = render(
      <AppHeader
        name="Atendente Teste"
        organization="MH Informática e Celulares"
        currentUnit={techUnit}
        permissions={ROLE_DEFAULT_PERMISSIONS.ATENDENTE}
      />,
    );

    expect(screen.getByRole("link", { name: /Início/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Atendimento/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Operação/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gestão/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Config\./i })).not.toBeInTheDocument();

    rerender(
      <AppHeader
        name="Técnico Teste"
        organization="MH Informática e Celulares"
        currentUnit={techUnit}
        permissions={ROLE_DEFAULT_PERMISSIONS.TECNICO}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Atendimento/i }));
    expect(screen.getByRole("menuitem", { name: /Ordens de serviço/i })).toBeInTheDocument();
    expect(screen.queryByRole("menuitem", { name: /Nova O\.S\./i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Gestão/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Config\./i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Abrir menu/i }));
    expect(screen.queryByText(/^Gestão$/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Configurações/i })).not.toBeInTheDocument();
  });
});

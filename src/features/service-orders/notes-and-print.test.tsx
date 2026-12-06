import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRpc,
  mockFrom,
  mockRevalidatePath,
  mockRefresh,
  mockBack,
  mockGetBusinessUnitContext,
  mockCan,
  mockRequireProfile,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockRefresh: vi.fn(),
  mockBack: vi.fn(),
  mockGetBusinessUnitContext: vi.fn(),
  mockCan: vi.fn(),
  mockRequireProfile: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh, back: mockBack }),
  redirect: vi.fn(),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: mockRpc,
    from: mockFrom,
  }),
}));

vi.mock("@/lib/business-units", () => ({
  getBusinessUnitContext: mockGetBusinessUnitContext,
}));

vi.mock("@/lib/permissions", () => ({
  can: mockCan,
}));

vi.mock("@/lib/access", () => ({
  requireAccess: vi.fn().mockResolvedValue(undefined),
  requireAdminAccess: vi.fn().mockResolvedValue(undefined),
  isOrgAdmin: vi.fn().mockResolvedValue(true),
  getMyPermissions: vi.fn().mockResolvedValue([]),
  getMyPermissionSet: vi.fn().mockResolvedValue(new Set()),
  hasAccess: vi.fn().mockResolvedValue(true),
}));

vi.mock("@/lib/auth", () => ({
  requireProfile: mockRequireProfile,
}));

import { AddServiceOrderNoteForm } from "./operations-forms";
import PrintServiceOrderPage from "@/app/(dashboard)/ordens-de-servico/[id]/imprimir/page";

const techUnit = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  name: "Assistência Técnica",
  code: "ASSISTENCIA",
  type: "TECHNICAL_ASSISTANCE" as const,
};

const orderId = "550e8400-e29b-41d4-a716-446655440000";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

beforeEach(() => {
  mockGetBusinessUnitContext.mockResolvedValue({
    current: techUnit,
    units: [techUnit],
    hasSelection: true,
  });
  mockCan.mockResolvedValue(true);
  mockRequireProfile.mockResolvedValue({
    id: "profile-1",
    organization_id: "org-1",
    organizations: { name: "MH Informática e Celulares" },
  });
});

describe("O.S.: anotações internas e visualização de ficha para impressão", () => {
  it("salva anotação interna via RPC, revalida a O.S. e limpa o campo", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "service_orders") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: { id: orderId } }),
              }),
            }),
          }),
        };
      }
      return {};
    });
    mockRpc.mockResolvedValue({ data: "note-1", error: null });

    render(<AddServiceOrderNoteForm serviceOrderId={orderId} />);

    const textarea = screen.getByLabelText(/Nova anotação interna/i);
    fireEvent.change(textarea, {
      target: { value: "  Cliente avisado sobre prazo da tela original.  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar anotação" }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("add_service_order_note", {
        p_service_order_id: orderId,
        p_note: "Cliente avisado sobre prazo da tela original.",
      });
    });

    expect(mockRevalidatePath).toHaveBeenCalledWith(`/ordens-de-servico/${orderId}`);
    expect(mockRefresh).toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent("Anotação interna adicionada.");
    expect(textarea).toHaveValue("");
  });

  it("abre a ficha de impressão com padrão ENTRY/A4 em duas vias e rejeita formato inválido", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "service_orders") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: orderId,
                  business_unit_id: techUnit.id,
                  customer_id: "customer-1",
                  number: "OS-00000003",
                  created_at: "2026-12-01T12:00:00Z",
                  equipment_name: "Galaxy s2",
                  brand_name: "Samsung",
                  model_name: "S2",
                  color: "Preta",
                  voltage: "Bivolt",
                  invoice_number: "NF-123",
                  serial_number: null,
                  imei: null,
                  reported_defect: "Não está ligando",
                  visible_damage: "Marcas de ralado",
                  accessories: "Carregador",
                  general_notes: "Observação pública",
                  service_total: 140,
                  parts_total: 50,
                  discount: 0,
                  total: 190,
                  advance_amount: 0,
                  warranty_until: null,
                  customers: {
                    name: "João Vitor Lima",
                    document: "390.111.220-10",
                    phone: "11981112010",
                    whatsapp: null,
                    email: "joao@demo.com",
                  },
                  attendant: { name: "Igor Polaci" },
                  technician: { name: "Igor Polaci" },
                  service_order_statuses: { name: "Orçamento pendente" },
                },
              }),
            }),
          }),
        };
      }
      if (table === "organizations") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  name: "MH Informática e Celulares",
                  legal_name: "MH Informática e Celulares Ltda",
                  document: "55.902.567/0001-23",
                  email: "contato@mhinformatica.com.br",
                  phone: "(44) 99938-4510",
                  logo_url: null,
                },
              }),
            }),
          }),
        };
      }
      if (table === "business_units") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  name: techUnit.name,
                  settings: {
                    address: "Avenida das Palmeiras, 646",
                    tagline: "Especializada em reparos de eletrônicos",
                    state_registration: "ISENTO",
                  },
                },
              }),
            }),
          }),
        };
      }
      if (table === "customer_addresses") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                order: () => ({
                  limit: async () => ({
                    data: [
                      {
                        zip_code: "87005002",
                        street: "Nardina Rodrigues Johansen",
                        number: "770",
                        complement: null,
                        neighborhood: "Loteamento Malbec",
                        city: "Maringá",
                        state: "PR",
                      },
                    ],
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            is: () => ({
              order: async () => ({ data: [] }),
            }),
          }),
        }),
      };
    });

    const element = await PrintServiceOrderPage({
      params: Promise.resolve({ id: orderId }),
      searchParams: Promise.resolve({}),
    });
    render(element);

    expect(screen.getByLabelText("Via Interna")).toBeInTheDocument();
    expect(screen.getByLabelText("Via Cliente")).toBeInTheDocument();
    expect(screen.getAllByRole("img", { name: "MH Informática e Celulares" })).toHaveLength(2);
    expect(screen.getByRole("img", { name: /Diagrama/i })).toBeInTheDocument();
    expect(screen.getAllByText("João Vitor Lima")).toHaveLength(2);
    expect(screen.getByText("Nardina Rodrigues Johansen")).toBeInTheDocument();
    expect(screen.getByText("Loteamento Malbec")).toBeInTheDocument();
    expect(screen.getByText("Maringá")).toBeInTheDocument();
    expect(screen.getAllByText("Assinatura Cliente")).toHaveLength(2);

    await expect(
      PrintServiceOrderPage({
        params: Promise.resolve({ id: orderId }),
        searchParams: Promise.resolve({ type: "ENTRY", format: "A3" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("renderiza ficha térmica 80mm mantendo os dados essenciais da O.S.", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "service_orders") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({
                data: {
                  id: orderId,
                  business_unit_id: techUnit.id,
                  customer_id: "customer-1",
                  number: "OS-00000003",
                  created_at: "2026-12-01T12:00:00Z",
                  equipment_name: "Galaxy s2",
                  brand_name: "Samsung",
                  model_name: "S2",
                  color: null,
                  voltage: null,
                  invoice_number: null,
                  serial_number: null,
                  imei: null,
                  reported_defect: "Não está ligando",
                  visible_damage: null,
                  accessories: null,
                  general_notes: null,
                  service_total: 140,
                  parts_total: 50,
                  discount: 0,
                  total: 190,
                  advance_amount: 0,
                  warranty_until: null,
                  customers: {
                    name: "João Vitor Lima",
                    document: "390.111.220-10",
                    phone: "11981112010",
                    whatsapp: null,
                    email: null,
                  },
                  attendant: { name: "Igor Polaci" },
                  technician: null,
                  service_order_statuses: { name: "Orçamento pendente" },
                },
              }),
            }),
          }),
        };
      }
      if (table === "organizations" || table === "business_units") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null }),
            }),
          }),
        };
      }
      if (table === "customer_addresses") {
        return {
          select: () => ({
            eq: () => ({
              order: () => ({
                order: () => ({
                  limit: async () => ({ data: [] }),
                }),
              }),
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            is: () => ({
              order: async () => ({ data: [] }),
            }),
          }),
        }),
      };
    });

    const element = await PrintServiceOrderPage({
      params: Promise.resolve({ id: orderId }),
      searchParams: Promise.resolve({ type: "RECEIPT", format: "THERMAL_80" }),
    });
    render(element);

    expect(screen.getAllByText(/OS-00000003/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Recibo de Serviço")).toBeInTheDocument();
    expect(screen.getByText("João Vitor Lima")).toBeInTheDocument();
    expect(screen.getByText("Assinatura Cliente")).toBeInTheDocument();
  });
});

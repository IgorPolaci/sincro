import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRpc,
  mockFrom,
  mockRevalidatePath,
  mockPush,
  mockRefresh,
  mockGetBusinessUnitContext,
  mockCan,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockGetBusinessUnitContext: vi.fn(),
  mockCan: vi.fn(),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  usePathname: () => "/vendas",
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

import { ROLE_DEFAULT_PERMISSIONS } from "@/lib/permission-catalog";

vi.mock("@/features/auth/actions", () => ({
  logout: vi.fn(),
}));

import { cancelSale, completeSale } from "./actions";
import { SaleForm } from "./sale-form";
import { AppHeader } from "@/components/layouts/app-header";
import { AppSidebar } from "@/components/layouts/app-sidebar";
import FinancePage from "@/app/(dashboard)/financeiro/page";
import CashFlowPage from "@/app/(dashboard)/financeiro/fluxo-de-caixa/page";
import GenericSection from "@/app/(dashboard)/[section]/page";
import SubsectionPage from "@/app/(dashboard)/[section]/[subsection]/page";
import CustomerDetail from "@/app/(dashboard)/clientes/[id]/page";
import SalesPage from "@/app/(dashboard)/vendas/page";
import SaleDetailPage from "@/app/(dashboard)/vendas/[id]/page";

const unitA = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  name: "Assistência Técnica",
  code: "ASSISTENCIA",
  type: "TECHNICAL_ASSISTANCE" as const,
};

const unitB = {
  id: "bbbb2222-2222-4222-8222-222222222222",
  name: "Loja e Delivery",
  code: "LOJA",
  type: "STORE_DELIVERY" as const,
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

beforeEach(() => {
  mockGetBusinessUnitContext.mockResolvedValue({
    current: unitA,
    units: [unitA, unitB],
    hasSelection: true,
  });
  mockCan.mockResolvedValue(true);
});

describe("PDV: venda com e sem cliente, cancelamento com reversão e remoção de Financeiro/Caixa", () => {
  it("conclui venda no formulário do PDV com cliente vazio gravando vínculo nulo (p_customer_id: null)", async () => {
    mockRpc.mockResolvedValue({ data: "sale-no-customer-1", error: null });

    render(
      <SaleForm
        products={[
          {
            id: "550e8400-e29b-41d4-a716-446655440000",
            name: "Película 3D",
            sku: "PEL-3D",
            barcode: null,
            sale_price: 25,
            stock: 10,
          },
        ]}
        customers={[{ id: "e478f4d0-9ea1-4b99-b512-494d53b2977c", name: "Mariana Oliveira" }]}
      />,
    );

    expect(screen.getByRole("option", { name: "Sem cliente vinculado" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Adicionar/i }));
    fireEvent.click(screen.getByRole("button", { name: "Restante" }));
    fireEvent.click(screen.getByRole("button", { name: "Concluir venda" }));

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("complete_sale", {
        p_business_unit_id: unitA.id,
        p_customer_id: null,
        p_items: [{ product_id: "550e8400-e29b-41d4-a716-446655440000", quantity: 1 }],
        p_payments: [{ method: "PIX", amount: 25, reference: "" }],
        p_discount: 0,
        p_notes: undefined,
        p_cash_session_id: undefined,
      });
    });

    expect(mockRevalidatePath).not.toHaveBeenCalledWith("/financeiro/fluxo-de-caixa");
    expect(mockPush).toHaveBeenCalledWith("/vendas/sale-no-customer-1");
  });

  it("permite concluir venda no PDV com pagamento em dinheiro sem exigir sessão de caixa", async () => {
    mockRpc.mockResolvedValue({ data: "sale-cash-1", error: null });

    render(
      <SaleForm
        products={[
          {
            id: "550e8400-e29b-41d4-a716-446655440000",
            name: "Cabo USB-C",
            sku: "CABO-01",
            barcode: null,
            sale_price: 30,
            stock: 10,
          },
        ]}
        customers={[]}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Adicionar/i }));

    const methodSelect = screen.getByDisplayValue("Pix");
    fireEvent.change(methodSelect, { target: { value: "CASH" } });

    fireEvent.click(screen.getByRole("button", { name: "Restante" }));

    expect(screen.queryByText(/Abra o caixa/i)).not.toBeInTheDocument();

    const submitBtn = screen.getByRole("button", { name: "Concluir venda" });
    expect(submitBtn).not.toBeDisabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(mockRpc).toHaveBeenCalledWith("complete_sale", {
        p_business_unit_id: unitA.id,
        p_customer_id: null,
        p_items: [{ product_id: "550e8400-e29b-41d4-a716-446655440000", quantity: 1 }],
        p_payments: [{ method: "CASH", amount: 30, reference: "" }],
        p_discount: 0,
        p_notes: undefined,
        p_cash_session_id: undefined,
      });
    });
  });

  it("preserva venda identificada quando um cliente válido é selecionado e rejeita UUID inválido", async () => {
    const customerId = "e478f4d0-9ea1-4b99-b512-494d53b2977c";
    mockRpc.mockResolvedValue({ data: "sale-with-customer-1", error: null });

    const identified = await completeSale({
      customerId,
      items: [{ product_id: "550e8400-e29b-41d4-a716-446655440000", quantity: 2 }],
      payments: [{ method: "PIX", amount: 50 }],
    });
    expect(identified).toEqual({ saleId: "sale-with-customer-1" });
    expect(mockRpc).toHaveBeenCalledWith(
      "complete_sale",
      expect.objectContaining({
        p_business_unit_id: unitA.id,
        p_customer_id: customerId,
      }),
    );

    mockRpc.mockClear();
    const invalid = await completeSale({
      customerId: "cliente-invalido",
      items: [{ product_id: "550e8400-e29b-41d4-a716-446655440000", quantity: 1 }],
      payments: [{ method: "PIX", amount: 25 }],
    });
    expect(invalid.error).toBeDefined();
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("cancela venda revertendo estoque corretamente e sem revalidar páginas retiradas", async () => {
    let currentStock = 8; // Estoque após venda de 2 unidades (10 -> 8)
    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === "cancel_sale") {
        currentStock += 2; // Reversão do estoque no cancelamento
        return { data: null, error: null };
      }
      return { data: null, error: null };
    });

    const formData = new FormData();
    formData.set("saleId", "550e8400-e29b-41d4-a716-446655440000");
    formData.set("reason", "Devolução imediata no balcão");
    formData.set("cashSessionId", "");

    const result = await cancelSale({}, formData);
    expect(result.success).toBe("Venda cancelada e estoque revertido com sucesso.");
    expect(currentStock).toBe(10);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/estoque");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/relatorios");
    expect(mockRevalidatePath).not.toHaveBeenCalledWith("/financeiro/fluxo-de-caixa");
  });

  it("bloqueia acesso direto por URL a /financeiro e /financeiro/fluxo-de-caixa e remove links dos menus em ambas as unidades", async () => {
    await expect(FinancePage()).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(CashFlowPage()).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(GenericSection({ params: Promise.resolve({ section: "financeiro" }) })).rejects.toThrow(
      "NEXT_NOT_FOUND",
    );
    await expect(
      SubsectionPage({ params: Promise.resolve({ section: "financeiro", subsection: "fluxo-de-caixa" }) }),
    ).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(
      CustomerDetail({
        params: Promise.resolve({ id: "e478f4d0-9ea1-4b99-b512-494d53b2977c" }),
        searchParams: Promise.resolve({ aba: "financeiro" }),
      }),
    ).rejects.toThrow("NEXT_NOT_FOUND");

    const { rerender } = render(
      <AppHeader
        name="Admin"
        organization="MH Informática e Celulares"
        currentUnit={unitA}
        permissions={ROLE_DEFAULT_PERMISSIONS.ADMIN}
      />,
    );
    expect(screen.queryByRole("link", { name: /Financeiro/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Caixa$/i })).not.toBeInTheDocument();

    rerender(
      <AppHeader
        name="Admin"
        organization="MH Informática e Celulares"
        currentUnit={unitB}
        permissions={ROLE_DEFAULT_PERMISSIONS.ADMIN}
      />,
    );
    expect(screen.queryByRole("link", { name: /Financeiro/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Caixa$/i })).not.toBeInTheDocument();

    cleanup();
    render(<AppSidebar unit={unitA} />);
    expect(screen.queryByRole("link", { name: /Financeiro/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Caixa$/i })).not.toBeInTheDocument();

    cleanup();
    render(<AppSidebar unit={unitB} />);
    expect(screen.queryByRole("link", { name: /Financeiro/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Caixa$/i })).not.toBeInTheDocument();
  });

  it("exibe 'Sem cliente vinculado' na listagem e no detalhe da venda quando customer_id é nulo e preserva o nome quando identificado", async () => {
    mockFrom.mockImplementation((table: string) => {
      if (table === "sales") {
        return {
          select: () => ({
            eq: (_col: string, val: string) => {
              if (val === "sale-anon") {
                return {
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: "sale-anon",
                        number: "00000101",
                        customer_id: null,
                        status: "COMPLETED",
                        subtotal: 50,
                        discount: 0,
                        total: 50,
                        notes: null,
                        created_at: "2026-11-20T12:00:00Z",
                        cancelled_at: null,
                        cancellation_reason: null,
                      },
                    }),
                  }),
                };
              }
              return {
                order: () => ({
                  range: async () => ({
                    data: [
                      {
                        id: "sale-anon",
                        number: "00000101",
                        status: "COMPLETED",
                        total: 50,
                        created_at: "2026-11-20T12:00:00Z",
                        customer_id: null,
                      },
                      {
                        id: "sale-cust",
                        number: "00000102",
                        status: "COMPLETED",
                        total: 80,
                        created_at: "2026-11-20T13:00:00Z",
                        customer_id: "cust-1",
                      },
                    ],
                    count: 2,
                  }),
                }),
              };
            },
          }),
        };
      }
      if (table === "customers") {
        return {
          select: () => ({
            in: async () => ({ data: [{ id: "cust-1", name: "Mariana Oliveira" }] }),
            eq: () => ({ maybeSingle: async () => ({ data: { name: "Mariana Oliveira" } }) }),
          }),
        };
      }
      if (table === "sale_items") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [
                  {
                    id: "item-1",
                    product_name: "Cabo USB-C",
                    sku: "CABO-01",
                    quantity: 1,
                    unit_price: 50,
                    total: 50,
                  },
                ],
              }),
            }),
          }),
        };
      }
      if (table === "payments") {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ id: "pay-1", method: "PIX", amount: 50, status: "PAID", reference: null }],
            }),
          }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              limit: async () => ({ data: [] }),
              order: () => ({ limit: async () => ({ data: [] }) }),
            }),
          }),
        }),
      };
    });

    const listElement = await SalesPage({ searchParams: Promise.resolve({}) });
    render(listElement);
    expect(screen.getByText(/Sem cliente vinculado/)).toBeInTheDocument();
    expect(screen.getByText(/Mariana Oliveira/)).toBeInTheDocument();

    cleanup();
    const detailElement = await SaleDetailPage({ params: Promise.resolve({ id: "sale-anon" }) });
    render(detailElement);
    expect(screen.getAllByText(/Sem cliente vinculado/).length).toBeGreaterThanOrEqual(1);
  });
});

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRedirect,
  mockPush,
  mockRefresh,
  mockRevalidatePath,
  mockRequireProfile,
  mockGetBusinessUnitContext,
  mockIsOrgAdmin,
  mockHasOrgPermission,
  mockGetMyPermissionSet,
  mockGetSessionProfile,
  mockFrom,
  mockRpc,
  mockInvoke,
} = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockRequireProfile: vi.fn(),
  mockGetBusinessUnitContext: vi.fn(),
  mockIsOrgAdmin: vi.fn(),
  mockHasOrgPermission: vi.fn(),
  mockGetMyPermissionSet: vi.fn(),
  mockGetSessionProfile: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
  mockInvoke: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  useRouter: () => ({ push: mockPush, refresh: mockRefresh, back: vi.fn() }),
  usePathname: () => "/admin/usuarios",
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("@/lib/auth", () => ({
  requireProfile: mockRequireProfile,
  getSessionProfile: mockGetSessionProfile,
}));

vi.mock("@/lib/business-units", () => ({
  getBusinessUnitContext: mockGetBusinessUnitContext,
}));

vi.mock("@/lib/access", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/access")>();
  return {
    ...actual,
    isOrgAdmin: mockIsOrgAdmin,
    hasOrgPermission: mockHasOrgPermission,
    getMyPermissionSet: mockGetMyPermissionSet,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: mockFrom,
    rpc: mockRpc,
    functions: { invoke: mockInvoke },
  }),
}));

vi.mock("@/features/auth/actions", () => ({
  logout: vi.fn(),
}));

vi.mock("@/features/business-units/actions", () => ({
  selectBusinessUnit: vi.fn(),
}));

import SelectBusinessPage from "@/app/selecionar-negocio/page";
import { UsersTable } from "./users-table";
import { UserForm } from "./user-form";
import { updateUserAction, createUserAction } from "./actions";
import type { BusinessUnitOption, OrganizationUser } from "./queries";

const techUnit: BusinessUnitOption = {
  id: "11111111-1111-4111-8111-111111111111",
  name: "MH Assistência Técnica",
  slug: "assistencia",
  type: "TECHNICAL_ASSISTANCE",
  active: true,
};

const storeUnit: BusinessUnitOption = {
  id: "22222222-2222-4222-8222-222222222222",
  name: "Loja e Delivery",
  slug: "loja-delivery",
  type: "STORE_DELIVERY",
  active: true,
};

const adminProfileId = "aaaa1111-1111-4111-8111-111111111111";
const targetProfileId = "bbbb2222-2222-4222-8222-222222222222";
const orgId = "99999999-9999-4999-8999-999999999999";

function buildUser(overrides?: Partial<OrganizationUser>): OrganizationUser {
  return {
    id: targetProfileId,
    authUserId: "auth-target",
    name: "Carlos Multi",
    email: "carlos@empresa.com",
    phone: "(11) 99999-1111",
    active: true,
    deletedAt: null,
    mustChangePassword: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    lastSignInAt: null,
    isOrgAdmin: false,
    storeAccesses: [
      {
        businessUnitId: techUnit.id,
        businessUnitName: techUnit.name,
        unitType: techUnit.type,
        roleCode: "TECNICO",
        overrides: { "service_order.create": true },
        effectivePermissions: [
          "customer.view",
          "service_order.view",
          "service_order.create",
          "service_order.update",
          "service_order.secret.view",
          "monitoring.view",
          "product.view",
          "inventory.view",
        ],
      },
      {
        businessUnitId: storeUnit.id,
        businessUnitName: storeUnit.name,
        unitType: storeUnit.type,
        roleCode: "ATENDENTE",
        overrides: { "ecommerce.manage": true, "sale.view": false },
        effectivePermissions: ["delivery.view", "ecommerce.manage", "customer.view", "product.view"],
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetMyPermissionSet.mockResolvedValue(new Set());
  mockRequireProfile.mockResolvedValue({
    id: adminProfileId,
    name: "Igor Admin",
    must_change_password: false,
  });
  mockGetSessionProfile.mockResolvedValue({
    id: adminProfileId,
    organization_id: orgId,
    active: true,
    deleted_at: null,
  });
});

afterEach(() => {
  cleanup();
});

describe("Gestão central de acessos e entrada em /selecionar-negocio", () => {
  it("exibe subtítulo atualizado e botão Usuários e permissões apenas ao administrador da organização mesmo com 1 loja", async () => {
    mockIsOrgAdmin.mockResolvedValue(true);
    mockHasOrgPermission.mockResolvedValue(true);
    mockGetBusinessUnitContext.mockResolvedValue({
      units: [
        {
          id: techUnit.id,
          type: techUnit.type,
          code: "ASSISTENCIA",
          name: techUnit.name,
        },
      ],
      current: null,
      hasSelection: false,
      canSwitchUnit: false,
      hadRevokedSelection: false,
    });

    const page = await SelectBusinessPage({ searchParams: Promise.resolve({}) });
    render(page);

    expect(
      screen.getByText("Escolha o negócio que deseja acessar. Cada loja tem seus próprios dados e permissões."),
    ).toBeInTheDocument();
    const adminLink = screen.getByRole("link", { name: /Usuários e permissões/i });
    expect(adminLink).toHaveAttribute("href", "/admin/usuarios");
    expect(screen.getByRole("button", { name: /Sair/i })).toBeInTheDocument();
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  it("redireciona colaborador comum com loja única direto para /dashboard e oculta Usuários e permissões com 2 lojas", async () => {
    mockIsOrgAdmin.mockResolvedValue(false);
    mockHasOrgPermission.mockResolvedValue(false);
    mockGetBusinessUnitContext.mockResolvedValue({
      units: [{ id: techUnit.id, type: techUnit.type, code: "ASSISTENCIA", name: techUnit.name }],
      current: { id: techUnit.id, type: techUnit.type, code: "ASSISTENCIA", name: techUnit.name },
      hasSelection: true,
      canSwitchUnit: false,
      hadRevokedSelection: false,
    });

    await expect(SelectBusinessPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NEXT_REDIRECT:/dashboard");

    mockGetBusinessUnitContext.mockResolvedValue({
      units: [
        { id: techUnit.id, type: techUnit.type, code: "ASSISTENCIA", name: techUnit.name },
        { id: storeUnit.id, type: storeUnit.type, code: "DELIVERY", name: storeUnit.name },
      ],
      current: null,
      hasSelection: false,
      canSwitchUnit: true,
      hadRevokedSelection: false,
    });

    const multiPage = await SelectBusinessPage({ searchParams: Promise.resolve({}) });
    render(multiPage);
    expect(screen.queryByRole("link", { name: /Usuários e permissões/i })).not.toBeInTheDocument();
  });

  it("exibe estado sem acesso para usuário com zero lojas vinculadas", async () => {
    mockIsOrgAdmin.mockResolvedValue(false);
    mockHasOrgPermission.mockResolvedValue(false);
    mockGetBusinessUnitContext.mockResolvedValue({
      units: [],
      current: null,
      hasSelection: false,
      canSwitchUnit: false,
      hadRevokedSelection: false,
    });

    const page = await SelectBusinessPage({ searchParams: Promise.resolve({}) });
    render(page);

    expect(screen.getByRole("heading", { name: /Sem acesso a lojas/i })).toBeInTheDocument();
  });

  it("UsersTable filtra por loja e exibe vínculos por unidade sem misturar revogação local com inativação da conta", () => {
    const adminUser = buildUser({
      id: adminProfileId,
      name: "Igor Admin",
      email: "igor@empresa.com",
      isOrgAdmin: true,
      storeAccesses: [],
    });
    const techOnly = buildUser({
      id: "33333333-3333-4333-8333-333333333333",
      name: "Pedro Bancada",
      email: "pedro@empresa.com",
      storeAccesses: [buildUser().storeAccesses[0]],
    });
    const deliveryOnly = buildUser({
      id: "44444444-4444-4444-8444-444444444444",
      name: "Ana Vitrine",
      email: "ana@empresa.com",
      storeAccesses: [buildUser().storeAccesses[1]],
    });

    render(
      <UsersTable
        users={[adminUser, techOnly, deliveryOnly]}
        units={[techUnit, storeUnit]}
        currentProfileId={adminProfileId}
      />,
    );

    expect(screen.getByText(/Admin da organização/i)).toBeInTheDocument();
    expect(screen.getByText(/Sem lojas liberadas/i, { selector: "span" })).toBeInTheDocument();

    const storeFilter = screen.getByLabelText(/Filtrar por loja/i);
    fireEvent.change(storeFilter, { target: { value: storeUnit.id } });
    expect(screen.getByText("Ana Vitrine")).toBeInTheDocument();
    expect(screen.queryByText("Pedro Bancada")).not.toBeInTheDocument();

    fireEvent.change(storeFilter, { target: { value: "NONE" } });
    expect(screen.getByText("Igor Admin")).toBeInTheDocument();
    expect(screen.queryByText("Ana Vitrine")).not.toBeInTheDocument();
  });

  it("UserForm reproduz acessos salvos, preserva escolhas ao alternar seções e diferencia revogação local", async () => {
    const user = buildUser({
      storeAccesses: [
        {
          businessUnitId: techUnit.id,
          businessUnitName: techUnit.name,
          unitType: techUnit.type,
          roleCode: "TECNICO",
          overrides: { "service_order.create": true },
          effectivePermissions: ["service_order.view", "service_order.create"],
        },
      ],
    });

    render(<UserForm mode="edit" units={[techUnit, storeUnit]} user={user} />);

    // Dados da conta aparecem uma única vez
    expect(screen.getAllByLabelText(/Nome completo/i)).toHaveLength(1);
    const techSwitch = screen.getByLabelText(`Liberar acesso em ${techUnit.name}`) as HTMLInputElement;
    const storeSwitch = screen.getByLabelText(`Liberar acesso em ${storeUnit.name}`) as HTMLInputElement;
    expect(techSwitch.checked).toBe(true);
    expect(storeSwitch.checked).toBe(false);

    // Libera a Loja Delivery, alterna módulos independentes (Pedidos vs E-commerce vs Entrega e cupons)
    fireEvent.click(storeSwitch);
    const storeSection = screen.getByTestId(`store-access-${storeUnit.id}`);
    expect(storeSection).toHaveTextContent("Pedidos online");
    expect(storeSection).toHaveTextContent("E-commerce e catálogo");
    expect(storeSection).toHaveTextContent("Entrega, horários e cupons");

    // Recolhe a Loja Delivery e confirma que Assistência preservou suas escolhas e pode revogar localmente
    fireEvent.click(within(storeSection).getByRole("button", { name: /Recolher/i }));
    fireEvent.click(techSwitch);
    expect(
      screen.getByText(/O acesso a MH Assistência Técnica será revogado ao salvar/i),
    ).toBeInTheDocument();

    // Reabilita Assistência e confirma que o perfil TECNICO salvo continua preservado
    fireEvent.click(techSwitch);
    expect(
      (screen.getByLabelText(`Perfil operacional em ${techUnit.name}`) as HTMLSelectElement).value,
    ).toBe("TECNICO");
  });

  it("bloqueia criação/edição por não-administrador e compensa alteração de e-mail se admin_update_profile_v2 falhar", async () => {
    mockIsOrgAdmin.mockResolvedValue(false);
    mockHasOrgPermission.mockResolvedValue(false);

    const deniedCreate = await createUserAction({
      name: "Teste",
      email: "teste@empresa.com",
      phone: "",
      isOrgAdmin: false,
      storeAccesses: [],
      password: "SenhaForte123",
      mustChangePassword: true,
    });
    expect(deniedCreate).toEqual({
      ok: false,
      error: "Acesso negado. Apenas administradores autorizados podem gerenciar usuários.",
    });

    // Agora como admin: e-mail muda no Auth, mas admin_update_profile_v2 falha (ex: último admin ativo) -> rollback de e-mail
    mockIsOrgAdmin.mockResolvedValue(true);
    mockHasOrgPermission.mockResolvedValue(true);

    mockFrom.mockImplementation((table: string) => {
      if (table === "business_units") {
        return {
          select: () => ({
            eq: async () => ({
              data: [{ id: storeUnit.id, type: "STORE_DELIVERY", active: true }],
              error: null,
            }),
          }),
        };
      }
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: targetProfileId, email: "antigo@empresa.com" },
                error: null,
              }),
            }),
          }),
        };
      }
      return {};
    });

    mockInvoke.mockResolvedValue({ data: { ok: true }, error: null });
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: "A organização precisa manter ao menos um administrador ativo" },
    });

    const partialFail = await updateUserAction({
      profileId: targetProfileId,
      name: "Carlos Multi",
      email: "novo@empresa.com",
      phone: "",
      isOrgAdmin: false,
      storeAccesses: [{ businessUnitId: storeUnit.id, roleCode: "ATENDENTE", overrides: {} }],
    });

    expect(partialFail.ok).toBe(false);
    if (!partialFail.ok) {
      expect(partialFail.error).toContain("administrador ativo");
      expect(partialFail.error).toContain("e-mail anterior foi restaurado automaticamente");
    }

    await waitFor(() => {
      expect(mockInvoke).toHaveBeenNthCalledWith(1, "admin-users", {
        body: { action: "update_email", profileId: targetProfileId, email: "novo@empresa.com" },
      });
      expect(mockInvoke).toHaveBeenNthCalledWith(2, "admin-users", {
        body: { action: "update_email", profileId: targetProfileId, email: "antigo@empresa.com" },
      });
    });
  });
});

import { describe, expect, it, beforeEach, vi } from "vitest";

const {
  mockRedirect,
  mockCookieGet,
  mockCookieDelete,
  mockRevalidatePath,
  mockGetSessionProfile,
  mockFrom,
  mockRpc,
} = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockCookieGet: vi.fn(),
  mockCookieDelete: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockGetSessionProfile: vi.fn(),
  mockFrom: vi.fn(),
  mockRpc: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "localhost:3000" }),
  cookies: async () => ({
    get: mockCookieGet,
    delete: mockCookieDelete,
    set: vi.fn(),
  }),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("@/lib/auth", () => ({
  getSessionProfile: mockGetSessionProfile,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: mockFrom,
    rpc: mockRpc,
  }),
}));

import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";
import { canAccessRoute, filterMenuGroups, ASSISTANCE_MENU, DELIVERY_MENU } from "@/lib/route-access";
import { saveServiceCatalogItemAction, toggleServiceCatalogItemActiveAction, archiveServiceCatalogItemAction } from "@/features/service-orders/catalog-actions";
import { transitionOrder } from "@/features/delivery/actions";
import { updateDeliverySettings } from "@/features/delivery/settings-actions";
import { saveEcommerceProduct, registerEcommerceImage } from "@/features/ecommerce/actions";

const orgId = "99999999-9999-4999-8999-999999999999";
const assistanceUnit = {
  id: "11111111-1111-4111-8111-111111111111",
  type: "TECHNICAL_ASSISTANCE" as const,
  code: "ASSISTENCIA",
  name: "MH Assistência Técnica",
};
const deliveryUnit = {
  id: "22222222-2222-4222-8222-222222222222",
  type: "STORE_DELIVERY" as const,
  code: "DELIVERY",
  name: "Loja e Delivery",
};

beforeEach(() => {
  vi.clearAllMocks();
  mockGetSessionProfile.mockResolvedValue({
    id: "profile-1",
    organization_id: orgId,
    active: true,
    deleted_at: null,
  });
});

describe("Isolamento operacional entre lojas e revogação durante sessão", () => {
  it("restringe menus e rotas para mesmo login com apenas O.S. na Assistência e apenas Pedidos no Delivery", async () => {
    // Assistência: somente service_order.view e service_order.create
    const assistancePerms = ["service_order.view", "service_order.create"] as const;
    const assistanceMenus = filterMenuGroups(ASSISTANCE_MENU, assistancePerms);
    expect(assistanceMenus.flatMap((g) => g.items).map((i) => i.href)).toEqual([
      "/ordens-de-servico",
      "/ordens-de-servico/nova",
    ]);
    expect(canAccessRoute("/vendas", assistancePerms, "TECHNICAL_ASSISTANCE")).toBe(false);
    expect(canAccessRoute("/configuracoes/servicos", assistancePerms, "TECHNICAL_ASSISTANCE")).toBe(false);

    // Delivery: somente delivery.view (nem PDV /vendas nem /delivery/configuracoes nem /ecommerce)
    const deliveryPerms = ["delivery.view"] as const;
    const deliveryMenus = filterMenuGroups(DELIVERY_MENU, deliveryPerms);
    expect(deliveryMenus.flatMap((g) => g.items).map((i) => i.href)).toEqual(["/pedidos"]);
    expect(canAccessRoute("/vendas", deliveryPerms, "STORE_DELIVERY")).toBe(false);
    expect(canAccessRoute("/ecommerce", deliveryPerms, "STORE_DELIVERY")).toBe(false);
    expect(canAccessRoute("/delivery/configuracoes", deliveryPerms, "STORE_DELIVERY")).toBe(false);

    // Simula tentativa direta por URL em /vendas no Delivery -> redireciona ao dashboard (tem widget delivery.view)
    mockCookieGet.mockReturnValue({ value: deliveryUnit.id });
    mockFrom.mockImplementation((table: string) => {
      if (table === "business_units") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [assistanceUnit, deliveryUnit], error: null }),
            }),
          }),
        };
      }
      return {};
    });
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "my_permissions") return { data: [...deliveryPerms], error: null };
      if (fn === "has_permission") return { data: false, error: null };
      return { data: null, error: null };
    });

    await expect(requireAccess("sale.view")).rejects.toThrow("NEXT_REDIRECT:/dashboard?acesso=negado");

    // Ações bloqueadas no servidor sem permissão efetiva
    const fd = new FormData();
    fd.set("orderId", "33333333-3333-4333-8333-333333333333");
    fd.set("status", "CONFIRMED");
    const orderResult = await transitionOrder({}, fd);
    expect(orderResult.error).toContain("permissão para operar pedidos");

    const settingsFd = new FormData();
    settingsFd.set("storeName", "Loja");
    settingsFd.set("minimumOrder", "0");
    settingsFd.set("whatsapp", "");
    settingsFd.set("openingHours", "");
    const settingsResult = await updateDeliverySettings({}, settingsFd);
    expect(settingsResult.error).toContain("permissão para alterar as configurações do delivery");
  });

  it("sinaliza seleção revogada quando Delivery é removida durante a sessão mantendo Assistência disponível", async () => {
    // Cookie ainda aponta para Delivery, mas banco passou a retornar somente Assistência
    mockCookieGet.mockReturnValue({ value: deliveryUnit.id });
    mockFrom.mockImplementation((table: string) => {
      if (table === "business_units") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [assistanceUnit], error: null }),
            }),
          }),
        };
      }
      return {};
    });

    const ctx = await getBusinessUnitContext();
    expect(ctx.hasSelection).toBe(false);
    expect(ctx.current).toBeNull();
    expect(ctx.hadRevokedSelection).toBe(true);
    expect(ctx.units).toEqual([assistanceUnit]);
  });

  it("bloqueia Serviços e valores no Delivery tanto por rota quanto por actions", async () => {
    mockCookieGet.mockReturnValue({ value: deliveryUnit.id });
    mockFrom.mockImplementation((table: string) => {
      if (table === "business_units") {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({ data: [assistanceUnit, deliveryUnit], error: null }),
            }),
          }),
        };
      }
      return {};
    });
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "my_permissions") {
        return { data: ["delivery.view", "service_catalog.manage"], error: null };
      }
      if (fn === "has_permission") {
        return { data: true, error: null };
      }
      return { data: null, error: null };
    });

    await expect(
      requireAccess("service_catalog.manage", { unitType: "TECHNICAL_ASSISTANCE" }),
    ).rejects.toThrow("NEXT_REDIRECT:/dashboard?acesso=negado");

    const saveAttempt = await saveServiceCatalogItemAction({
      name: "Troca de tela",
      price: 250,
      warrantyDays: 90,
      active: true,
      position: 0,
    });
    expect(saveAttempt.error).toContain("exclusivo da Assistência Técnica");

    const toggleAttempt = await toggleServiceCatalogItemActiveAction({
      id: "44444444-4444-4444-8444-444444444444",
      active: false,
    });
    expect(toggleAttempt.error).toContain("exclusivo da Assistência Técnica");

    const archiveAttempt = await archiveServiceCatalogItemAction("44444444-4444-4444-8444-444444444444");
    expect(archiveAttempt.error).toContain("exclusivo da Assistência Técnica");
  });

  it("rejeita anúncio inválido/quarantined ou pertencente a outra unidade ao salvar ou anexar imagem", async () => {
    mockCookieGet.mockReturnValue({ value: deliveryUnit.id });
    mockRpc.mockImplementation(async (fn: string, args?: { requested?: string }) => {
      if (fn === "current_organization_id") return { data: orgId, error: null };
      if (fn === "has_permission") return { data: args?.requested === "ecommerce.manage", error: null };
      return { data: null, error: null };
    });

    mockFrom.mockImplementation((table: string) => {
      if (table === "business_units") {
        return {
          select: () => ({
            eq: (col: string) => {
              if (col === "active") {
                return {
                  order: async () => ({ data: [deliveryUnit], error: null }),
                };
              }
              return {
                single: async () => ({ data: { organization_id: orgId }, error: null }),
              };
            },
          }),
        };
      }
      if (table === "ecommerce_products") {
        // Simula consulta com inner join em products filtrada por unitId + removed_at is null retornando vazio
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                eq: () => ({
                  is: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      return {};
    });

    const fd = new FormData();
    fd.set("listingId", "55555555-5555-4555-8555-555555555555");
    fd.set("displayName", "Peça Assistência");
    fd.set("slug", "peca-assistencia");
    fd.set("categoryId", "66666666-6666-4666-8666-666666666666");
    fd.set("onlinePrice", "99.90");
    fd.set("promotionalPrice", "");
    fd.set("promotionStartsAt", "");
    fd.set("promotionEndsAt", "");
    fd.set("maxPerOrder", "");
    fd.set("seoTitle", "");
    fd.set("shortDescription", "");
    fd.set("description", "");
    fd.set("seoDescription", "");
    fd.set("sortOrder", "0");
    const saveRes = await saveEcommerceProduct({}, fd);
    expect(saveRes.error).toContain("vínculo inválido");

    const imgRes = await registerEcommerceImage({
      listingId: "55555555-5555-4555-8555-555555555555",
      storagePath: `${orgId}/${deliveryUnit.id}/55555555-5555-4555-8555-555555555555/foto.webp`,
      isPrimary: true,
    });
    expect(imgRes.error).toContain("Produto não encontrado");
  });
});

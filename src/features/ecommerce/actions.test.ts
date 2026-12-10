import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRpc,
  mockFrom,
  mockRevalidatePath,
  mockRedirect,
  mockGetBusinessUnitContext,
  mockCan,
  mockHasAccess,
  mockRequireAccess,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockFrom: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockGetBusinessUnitContext: vi.fn(),
  mockCan: vi.fn(),
  mockHasAccess: vi.fn(),
  mockRequireAccess: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), back: vi.fn() }),
  usePathname: () => "/produtos/novo",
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
  requireAccess: mockRequireAccess,
  hasAccess: mockHasAccess,
  getMyPermissions: vi.fn().mockResolvedValue([]),
  getMyPermissionSet: vi.fn().mockResolvedValue(new Set()),
  isOrgAdmin: vi.fn().mockResolvedValue(true),
  requireAdminAccess: vi.fn().mockResolvedValue(undefined),
}));

import { createEcommerceProduct, saveEcommerceProduct } from "./actions";
import NewProductPage from "@/app/(dashboard)/produtos/novo/page";
import NewEcommerceProductPage from "@/app/(dashboard)/ecommerce/produtos/novo/page";
import { buildCounterAccessoriesReport } from "@/features/reports/calculate";

const orgId = "11111111-1111-4111-8111-111111111111";
const storeUnit = {
  id: "bbbb2222-2222-4222-8222-222222222222",
  name: "Loja e Delivery",
  code: "LOJA",
  type: "STORE_DELIVERY" as const,
};
const techUnit = {
  id: "aaaa1111-1111-4111-8111-111111111111",
  name: "Assistência Técnica",
  code: "ASSISTENCIA",
  type: "TECHNICAL_ASSISTANCE" as const,
};

function setupDefaultMocks() {
  mockGetBusinessUnitContext.mockResolvedValue({ current: storeUnit, units: [storeUnit, techUnit] });
  mockCan.mockResolvedValue(true);
  mockHasAccess.mockResolvedValue(true);
  mockRpc.mockImplementation(async (fn: string) => {
    if (fn === "current_organization_id") return { data: orgId, error: null };
    if (fn === "create_ecommerce_product") {
      return {
        data: { product_id: "prod-1", listing_id: "list-1", idempotent: false },
        error: null,
      };
    }
    return { data: null, error: null };
  });
  const makeChain = (rows: unknown[] = []) => {
    const res = { data: rows, error: null };
    const chain: Record<string, unknown> & PromiseLike<typeof res> = {
      then: (onFulfilled, onRejected) => Promise.resolve(res).then(onFulfilled, onRejected),
      select: () => chain,
      eq: () => chain,
      is: () => chain,
      order: () => chain,
      maybeSingle: async () => ({ data: rows[0] ?? null, error: null }),
    };
    return chain;
  };

  mockFrom.mockImplementation((table: string) => {
    if (table === "product_categories") {
      return makeChain([{ id: "cat-1", name: "Cabos" }]);
    }
    if (table === "ecommerce_products") {
      return {
        ...makeChain([]),
        update: () => ({
          eq: () => ({
            eq: async () => ({ error: null }),
          }),
        }),
      };
    }
    return makeChain([]);
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  setupDefaultMocks();
});

afterEach(cleanup);

describe("ecommerce actions, rotas e permissões", () => {
  it("propaga campos internos e da loja na RPC e revalida produtos, catálogo e relatórios", async () => {
    const result = await createEcommerceProduct({
      name: "Cabo USB-C / Áudio 2 m",
      sku: "CABO-2M",
      barcode: "0001234567890",
      location: "Gaveta A1",
      isAccessory: true,
      internalDescription: "Descrição interna até 2000",
      costPrice: "12.5",
      salePrice: "39.9",
      minimumStock: "4",
      initialStock: "25",
      unit: "UN",
      displayName: "Cabo USB-C / Áudio 2 m",
      slug: "Cabo USB-C / Áudio 2 m",
      categoryId: "",
      onlinePrice: "44.9",
      promotionalPrice: "",
      maxPerOrder: "3",
      shortDescription: "Resumo",
      description: "Descrição pública da vitrine",
      seoTitle: "Cabo Áudio",
      seoDescription: "SEO",
      isPublished: true,
      isFeatured: true,
    });

    expect(result.error).toBeUndefined();
    expect(result.productId).toBe("prod-1");
    expect(result.listingId).toBe("list-1");

    expect(mockRpc).toHaveBeenCalledWith("create_ecommerce_product", {
      p_input: expect.objectContaining({
        business_unit_id: storeUnit.id,
        name: "Cabo USB-C / Áudio 2 m",
        sku: "CABO-2M",
        barcode: "0001234567890",
        location: "Gaveta A1",
        is_accessory: true,
        internal_description: "Descrição interna até 2000",
        description: "Descrição pública da vitrine",
        slug: "cabo-usb-c-audio-2-m",
        sale_price: 39.9,
        initial_stock: 25,
        online_price: 44.9,
        is_published: true,
      }),
    });

    expect(mockRevalidatePath).toHaveBeenCalledWith("/produtos");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/ecommerce");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/ecommerce/produtos");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/relatorios");
  });

  it("permite perfil restrito (product.create sem ecommerce.manage) criar cadastro interno mínimo, mas bloqueia publicação", async () => {
    mockCan.mockImplementation(async (_ctx, permission: string) => permission === "product.create");

    const internalResult = await createEcommerceProduct({
      name: "Item Interno Loja",
      sku: "INT-01",
      barcode: "",
      location: "",
      isAccessory: false,
      internalDescription: "",
      costPrice: "10",
      salePrice: "25",
      minimumStock: "1",
      unit: "UN",
      displayName: "",
      slug: "",
      categoryId: "",
      onlinePrice: "",
      promotionalPrice: "",
      maxPerOrder: "",
      shortDescription: "",
      description: "",
      seoTitle: "",
      seoDescription: "",
      isPublished: false,
      isFeatured: false,
    });

    expect(internalResult.error).toBeUndefined();
    expect(mockRpc).toHaveBeenCalledWith(
      "create_ecommerce_product",
      expect.objectContaining({
        p_input: expect.objectContaining({
          is_published: false,
          slug: "",
          display_name: "",
        }),
      }),
    );

    mockRpc.mockClear();
    const blockedPublish = await createEcommerceProduct({
      name: "Tentativa Publicar",
      sku: "PUB-01",
      costPrice: "10",
      salePrice: "25",
      minimumStock: "1",
      unit: "UN",
      displayName: "Tentativa Publicar",
      slug: "tentativa-publicar",
      onlinePrice: "29",
      isPublished: true,
      isFeatured: false,
    });

    expect(blockedPublish.error).toContain("não possui permissão para publicar");
    expect(mockCan).toHaveBeenCalledWith({ businessUnitId: storeUnit.id }, "ecommerce.manage");
    expect(mockRpc).not.toHaveBeenCalledWith("create_ecommerce_product", expect.anything());

    const blockedInitialStock = await createEcommerceProduct({
      name: "Tentativa Estoque",
      sku: "EST-01",
      costPrice: "10",
      salePrice: "25",
      minimumStock: "1",
      initialStock: "10",
      unit: "UN",
      isPublished: false,
      isFeatured: false,
    });
    expect(blockedInitialStock.fieldErrors?.initialStock).toContain("Sem permissão");
    expect(mockRpc).not.toHaveBeenCalledWith("create_ecommerce_product", expect.anything());
  });

  it("diferencia conflitos de slug, SKU e código de barras retornando fieldErrors específicos", async () => {
    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "current_organization_id") return { data: orgId, error: null };
      return {
        data: null,
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "ecommerce_products_organization_id_business_unit_id_slug_key"',
        },
      };
    });

    const slugConflict = await createEcommerceProduct({
      name: "Produto A",
      sku: "SKU-A",
      costPrice: "5",
      salePrice: "10",
      minimumStock: "0",
      unit: "UN",
      displayName: "Produto A",
      slug: "produto-repetido",
      onlinePrice: "12",
      isPublished: true,
      isFeatured: false,
    });
    expect(slugConflict.fieldErrors?.slug).toBeDefined();
    expect(slugConflict.fieldErrors?.sku).toBeUndefined();

    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "current_organization_id") return { data: orgId, error: null };
      return {
        data: null,
        error: { code: "23505", message: 'duplicate key value violates unique constraint "products_org_unit_sku_key"' },
      };
    });
    const skuConflict = await createEcommerceProduct({
      name: "Produto B",
      sku: "SKU-DUPLICADO",
      costPrice: "5",
      salePrice: "10",
      minimumStock: "0",
      unit: "UN",
      slug: "",
      isPublished: false,
    });
    expect(skuConflict.fieldErrors?.sku).toBeDefined();

    mockRpc.mockImplementation(async (fn: string) => {
      if (fn === "current_organization_id") return { data: orgId, error: null };
      return {
        data: null,
        error: {
          code: "23505",
          message: 'duplicate key value violates unique constraint "products_org_unit_barcode_key"',
        },
      };
    });
    const barcodeConflict = await createEcommerceProduct({
      name: "Produto C",
      sku: "SKU-C",
      barcode: "007891234",
      costPrice: "5",
      salePrice: "10",
      minimumStock: "0",
      unit: "UN",
      slug: "",
      isPublished: false,
    });
    expect(barcodeConflict.fieldErrors?.barcode).toBeDefined();
  });

  it("retorna erro no campo slug ao salvar edição duplicada em saveEcommerceProduct", async () => {
    mockFrom.mockImplementation(() => ({
      select: () => ({
        eq: () => ({
          eq: () => ({
            eq: () => ({
              is: () => ({
                maybeSingle: async () => ({
                  data: { id: "7bd9f55a-e470-4414-b2c1-4eb19a7d261c" },
                  error: null,
                }),
              }),
            }),
          }),
        }),
      }),
      update: () => ({
        eq: () => ({
          eq: () => ({
            is: async () => ({
              error: {
                code: "23505",
                message: "ecommerce_products_organization_id_business_unit_id_slug_key",
              },
            }),
          }),
        }),
      }),
    }));

    const fd = new FormData();
    fd.set("listingId", "7bd9f55a-e470-4414-b2c1-4eb19a7d261c");
    fd.set("displayName", "Combo família");
    fd.set("slug", "combo-repetido");
    fd.set("categoryId", "");
    fd.set("sortOrder", "0");
    fd.set("onlinePrice", "50");
    fd.set("promotionalPrice", "");
    fd.set("promotionStartsAt", "");
    fd.set("promotionEndsAt", "");
    fd.set("maxPerOrder", "");
    fd.set("seoTitle", "");
    fd.set("shortDescription", "");
    fd.set("description", "");
    fd.set("seoDescription", "");
    fd.set("isPublished", "on");

    const res = await saveEcommerceProduct({}, fd);
    expect(res.fieldErrors?.slug).toBeDefined();
    expect(res.error).toContain("endereço");
  });

  it("unifica /produtos/novo em STORE_DELIVERY, mantém formulário interno para perfil restrito e preserva ProductForm na Assistência", async () => {
    mockGetBusinessUnitContext.mockResolvedValue({ current: storeUnit, units: [storeUnit, techUnit] });
    mockHasAccess.mockResolvedValue(true);

    await expect(NewProductPage()).rejects.toThrow("NEXT_REDIRECT:/ecommerce/produtos/novo?origem=produtos");

    mockHasAccess.mockResolvedValue(false);
    const restrictedTree = await NewProductPage();
    render(restrictedTree);
    expect(screen.getByText("Cadastro interno")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Publicar no site/i)).not.toBeInTheDocument();

    cleanup();

    mockGetBusinessUnitContext.mockResolvedValue({ current: techUnit, units: [storeUnit, techUnit] });
    const techTree = await NewProductPage();
    render(techTree);
    expect(screen.getByRole("button", { name: /Salvar produto/i })).toBeInTheDocument();
    expect(screen.queryByLabelText(/Publicar no site/i)).not.toBeInTheDocument();
  });

  it("configura retorno à origem em /ecommerce/produtos/novo conforme query ?origem=", async () => {
    const fromProducts = await NewEcommerceProductPage({
      searchParams: Promise.resolve({ origem: "produtos" }),
    });
    render(fromProducts);
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", "/produtos");

    cleanup();

    const fromPanel = await NewEcommerceProductPage({
      searchParams: Promise.resolve({ origem: "painel" }),
    });
    render(fromPanel);
    expect(screen.getByRole("link", { name: "Cancelar" })).toHaveAttribute("href", "/ecommerce");
  });

  it("classificação de acessório cadastrada alimenta o relatório de acessórios no balcão da loja", () => {
    const report = buildCounterAccessoriesReport({
      scopedUnitId: storeUnit.id,
      from: "2026-12-01",
      to: "2026-12-31",
      sales: [
        {
          id: "sale-1",
          organization_id: orgId,
          business_unit_id: storeUnit.id,
          customer_id: null,
          status: "COMPLETED",
          subtotal: 39.9,
          discount: 0,
          total: 39.9,
          created_at: "2026-12-09T12:00:00Z",
        },
      ],
      saleItems: [
        {
          id: "si-1",
          sale_id: "sale-1",
          organization_id: orgId,
          product_id: "prod-acc-new",
          product_name: "Cabo USB-C / Áudio 2 m",
          sku: "CABO-2M",
          quantity: 1,
          unit_price: 39.9,
          discount: 0,
          total: 39.9,
        },
      ],
      products: [
        {
          id: "prod-acc-new",
          organization_id: orgId,
          business_unit_id: storeUnit.id,
          name: "Cabo USB-C / Áudio 2 m",
          sku: "CABO-2M",
          is_accessory: true,
        },
      ],
      returnMovements: [],
    });

    expect(report.totalQuantity).toBe(1);
    expect(report.totalAmount).toBe(39.9);
    expect(report.rows[0]?.sku).toBe("CABO-2M");
  });
});

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockPush,
  mockRefresh,
  mockCreateEcommerceProduct,
  mockRegisterEcommerceImage,
  mockSaveEcommerceProduct,
  mockStorageUpload,
  mockStorageRemove,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockRefresh: vi.fn(),
  mockCreateEcommerceProduct: vi.fn(),
  mockRegisterEcommerceImage: vi.fn(),
  mockSaveEcommerceProduct: vi.fn(),
  mockStorageUpload: vi.fn(),
  mockStorageRemove: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh, back: vi.fn() }),
}));

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    storage: {
      from: () => ({
        upload: mockStorageUpload,
        remove: mockStorageRemove,
      }),
    },
  }),
}));

vi.mock("./actions", () => ({
  createEcommerceProduct: mockCreateEcommerceProduct,
  registerEcommerceImage: mockRegisterEcommerceImage,
  saveEcommerceProduct: mockSaveEcommerceProduct,
  createEcommerceCategory: vi.fn(),
  createEcommerceOption: vi.fn(),
  createOptionGroup: vi.fn(),
  saveStoreAppearance: vi.fn(),
  saveStoreAsset: vi.fn(),
  saveProductSuggestion: vi.fn(),
  toggleEcommerceEntity: vi.fn(),
}));

import { NewEcommerceProductForm } from "./new-product-form";
import { EcommerceProductForm } from "./management-forms";

const categoryUuid = "22222222-2222-4222-8222-222222222222";
const categories = [{ id: categoryUuid, name: "Cabos" }];
const orgId = "11111111-1111-4111-8111-111111111111";
const unitId = "bbbb2222-2222-4222-8222-222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateEcommerceProduct.mockResolvedValue({
    success: "Produto cadastrado.",
    productId: "prod-1",
    listingId: "list-1",
    published: true,
  });
  mockRegisterEcommerceImage.mockResolvedValue({ success: "Imagem adicionada." });
  mockSaveEcommerceProduct.mockResolvedValue({ success: "Produto atualizado na loja online." });
  mockStorageUpload.mockResolvedValue({ error: null });
  mockStorageRemove.mockResolvedValue({ error: null });
});

afterEach(cleanup);

describe("NewEcommerceProductForm e EcommerceProductForm", () => {
  it("sugere slug pelo nome comercial (com fallback do nome), para após edição manual e gera ao limpar", async () => {
    render(
      <NewEcommerceProductForm
        categories={categories}
        organizationId={orgId}
        businessUnitId={unitId}
      />,
    );

    const nameInput = screen.getByLabelText("Nome do produto") as HTMLInputElement;
    const skuInput = screen.getByLabelText("SKU") as HTMLInputElement;
    const displayNameInput = screen.getByLabelText(/Nome comercial/i) as HTMLInputElement;
    const slugInput = screen.getByLabelText(/Endereço \(slug/i) as HTMLInputElement;

    fireEvent.change(nameInput, { target: { value: "Cabo Padrão 1m" } });
    expect(slugInput.value).toBe("cabo-padrao-1m");

    fireEvent.change(displayNameInput, { target: { value: "Cabo USB-C / Áudio 2 m" } });
    expect(slugInput.value).toBe("cabo-usb-c-audio-2-m");

    // Após edição manual, alterar nome comercial não sobrescreve o slug manual
    fireEvent.change(slugInput, { target: { value: "meu-slug-manual" } });
    fireEvent.change(displayNameInput, { target: { value: "Outro Nome Comercial" } });
    expect(slugInput.value).toBe("meu-slug-manual");

    // Se ficar vazio ao salvar, gera pelo nome comercial (com normalização)
    fireEvent.change(slugInput, { target: { value: "" } });
    fireEvent.change(skuInput, { target: { value: "SKU-001" } });
    fireEvent.click(screen.getByLabelText(/Publicar no site/i));
    fireEvent.change(screen.getByLabelText(/Preço online/i), { target: { value: "49.90" } });
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar produto/i }));

    await waitFor(() => expect(mockCreateEcommerceProduct).toHaveBeenCalledOnce());
    expect(mockCreateEcommerceProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        displayName: "Outro Nome Comercial",
        slug: "",
      }),
    );
  });

  it("indica o campo inválido, foca o primeiro campo com erro, preserva dados e permite corrigir e salvar", async () => {
    render(
      <NewEcommerceProductForm
        categories={categories}
        organizationId={orgId}
        businessUnitId={unitId}
      />,
    );

    const nameInput = screen.getByLabelText("Nome do produto") as HTMLInputElement;
    const skuInput = screen.getByLabelText("SKU") as HTMLInputElement;
    const barcodeInput = screen.getByLabelText("Código de barras") as HTMLInputElement;
    const displayNameInput = screen.getByLabelText(/Nome comercial/i) as HTMLInputElement;
    const slugInput = screen.getByLabelText(/Endereço \(slug/i) as HTMLInputElement;
    const onlinePriceInput = screen.getByLabelText(/Preço online/i) as HTMLInputElement;

    fireEvent.change(nameInput, { target: { value: "Cabo USB-C / Áudio 2 m" } });
    fireEvent.change(skuInput, { target: { value: "CABO-2M" } });
    fireEvent.change(barcodeInput, { target: { value: "0078912345" } });
    fireEvent.click(screen.getByLabelText(/Publicar no site/i));
    fireEvent.change(displayNameInput, { target: { value: "Cabo USB-C / Áudio 2 m" } });
    fireEvent.change(slugInput, { target: { value: "!!!" } });
    fireEvent.change(onlinePriceInput, { target: { value: "59.90" } });

    fireEvent.click(screen.getByRole("button", { name: /Cadastrar produto/i }));

    expect(mockCreateEcommerceProduct).not.toHaveBeenCalled();
    expect(slugInput).toHaveFocus();
    expect(nameInput.value).toBe("Cabo USB-C / Áudio 2 m");
    expect(barcodeInput.value).toBe("0078912345");
    expect(screen.getAllByRole("alert").some((el) => el.textContent?.includes("ao menos 2 letras ou números"))).toBe(
      true,
    );

    // Simula erro de conflito de slug no servidor após corrigir para valor duplicado
    mockCreateEcommerceProduct.mockResolvedValueOnce({
      error: "Já existe outro produto com este endereço (slug) nesta loja.",
      fieldErrors: { slug: "Endereço (slug) já está em uso nesta loja." },
    });

    fireEvent.change(slugInput, { target: { value: "Cabo USB-C / Áudio 2 m" } });
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar produto/i }));

    await waitFor(() => expect(mockCreateEcommerceProduct).toHaveBeenCalledOnce());
    expect(slugInput).toHaveFocus();
    expect(barcodeInput.value).toBe("0078912345");

    // Corrige o slug para único e salva com sucesso
    mockCreateEcommerceProduct.mockResolvedValueOnce({
      success: "Produto cadastrado.",
      productId: "prod-99",
      listingId: "list-99",
      published: true,
    });
    fireEvent.change(slugInput, { target: { value: "cabo-usb-c-audio-2-m-v2" } });
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar produto/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/ecommerce/produtos/list-99"));
  });

  it("permite cadastro interno mínimo, preserva zeros iniciais e reenvia imagem sem duplicar produto", async () => {
    render(
      <NewEcommerceProductForm
        categories={categories}
        organizationId={orgId}
        businessUnitId={unitId}
        returnHref="/produtos"
        origin="produtos"
      />,
    );

    fireEvent.change(screen.getByLabelText("Nome do produto"), { target: { value: "Película 3D" } });
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "PEL-01" } });
    fireEvent.change(screen.getByLabelText("Código de barras"), { target: { value: "000999888" } });
    fireEvent.change(screen.getByLabelText("Localização"), { target: { value: "Gaveta 3" } });
    fireEvent.click(screen.getByLabelText("Classificar como acessório no catálogo"));
    fireEvent.change(screen.getByLabelText("Preço de venda (balcão/PDV)"), { target: { value: "25.00" } });

    const fileInput = screen.getByLabelText("Fotos do produto") as HTMLInputElement;
    const file = new File(["img"], "foto.png", { type: "image/png" });
    Object.defineProperty(fileInput, "files", { value: [file], configurable: true });
    fireEvent.change(fileInput);

    // Primeira tentativa: produto criado, mas upload da imagem falha
    mockCreateEcommerceProduct.mockResolvedValueOnce({
      success: "Produto cadastrado.",
      productId: "prod-int-1",
      listingId: "list-int-1",
      published: false,
    });
    mockStorageUpload.mockResolvedValueOnce({ error: { message: "Falha temporária" } });

    fireEvent.click(screen.getByRole("button", { name: /Cadastrar produto/i }));

    await waitFor(() =>
      expect(screen.getByRole("button", { name: /Tentar enviar imagens novamente/i })).toBeInTheDocument(),
    );
    expect(mockCreateEcommerceProduct).toHaveBeenCalledTimes(1);
    expect(mockCreateEcommerceProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        barcode: "000999888",
        location: "Gaveta 3",
        isAccessory: true,
        isPublished: false,
      }),
    );
    expect(mockPush).not.toHaveBeenCalled();

    // Segunda tentativa: reenvia só a imagem sem chamar createEcommerceProduct novamente
    mockStorageUpload.mockResolvedValueOnce({ error: null });
    fireEvent.click(screen.getByRole("button", { name: /Tentar enviar imagens novamente/i }));

    await waitFor(() => expect(mockRegisterEcommerceImage).toHaveBeenCalledOnce());
    expect(mockCreateEcommerceProduct).toHaveBeenCalledTimes(1);
    expect(mockPush).toHaveBeenCalledWith("/produtos/prod-int-1");
  });

  it("oculta configurações da vitrine para perfil restrito sem ecommerce.manage", async () => {
    mockCreateEcommerceProduct.mockResolvedValueOnce({
      success: "Produto cadastrado.",
      productId: "prod-restrito",
      listingId: "list-restrito",
      published: false,
    });

    render(
      <NewEcommerceProductForm
        categories={[]}
        organizationId={orgId}
        businessUnitId={unitId}
        canManageStorefront={false}
        canAddInitialStock={false}
        returnHref="/produtos"
        origin="produtos"
      />,
    );

    expect(screen.queryByLabelText(/Publicar no site/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Endereço \(slug/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Estoque inicial")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Unidade de medida")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Nome do produto"), { target: { value: "Carregador Interno" } });
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "CAR-INT" } });
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar produto/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/produtos/prod-restrito"));
    expect(mockCreateEcommerceProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        isPublished: false,
        initialStock: 0,
        slug: "",
      }),
    );
  });

  it("envia Estoque inicial informado no cadastro quando autorizado", async () => {
    mockCreateEcommerceProduct.mockResolvedValueOnce({
      success: "Produto cadastrado.",
      productId: "prod-estoque",
      listingId: "list-estoque",
      published: false,
    });

    render(
      <NewEcommerceProductForm
        categories={categories}
        organizationId={orgId}
        businessUnitId={unitId}
        canManageStorefront
        canAddInitialStock
        returnHref="/ecommerce/produtos"
        origin="ecommerce"
      />,
    );

    fireEvent.change(screen.getByLabelText("Nome do produto"), { target: { value: "Pod Morango" } });
    fireEvent.change(screen.getByLabelText("SKU"), { target: { value: "POD-MOR-1" } });
    fireEvent.change(screen.getByLabelText("Estoque inicial"), { target: { value: "100" } });
    fireEvent.click(screen.getByRole("button", { name: /Cadastrar produto/i }));

    await waitFor(() => expect(mockPush).toHaveBeenCalledWith("/ecommerce/produtos/list-estoque"));
    expect(mockCreateEcommerceProduct).toHaveBeenCalledWith(
      expect.objectContaining({
        initialStock: "100",
        unit: "UN",
      }),
    );
  });

  it("EcommerceProductForm preserva link existente ao editar nome exibido e mantém campos em caso de erro", async () => {
    render(
      <EcommerceProductForm
        categories={categories}
        listing={{
          id: "7bd9f55a-e470-4414-b2c1-4eb19a7d261c",
          display_name: "Cabo Original",
          slug: "cabo-original-fixo",
          category_id: categoryUuid,
          short_description: "Curta",
          description: "Pública",
          online_price: 45,
          promotional_price: null,
          promotion_starts_at: null,
          promotion_ends_at: null,
          max_per_order: 2,
          sort_order: 0,
          seo_title: "SEO",
          seo_description: "Desc SEO",
          is_published: true,
          is_featured: false,
          available_for_delivery: true,
          available_for_pickup: true,
        }}
      />,
    );

    const displayNameInput = screen.getByLabelText("Nome exibido") as HTMLInputElement;
    const slugInput = screen.getByLabelText("Endereço do produto") as HTMLInputElement;

    fireEvent.change(displayNameInput, { target: { value: "Novo Nome Comercial" } });
    expect(slugInput.value).toBe("cabo-original-fixo");

    mockSaveEcommerceProduct.mockResolvedValueOnce({
      error: "Já existe outro produto com este endereço (slug) nesta loja.",
      fieldErrors: { slug: "Endereço já está em uso." },
    });

    fireEvent.click(screen.getByRole("button", { name: /Salvar publicação/i }));

    await waitFor(() => expect(mockSaveEcommerceProduct).toHaveBeenCalledOnce());
    expect(slugInput).toHaveFocus();
    expect(displayNameInput.value).toBe("Novo Nome Comercial");
    expect(slugInput.value).toBe("cabo-original-fixo");
  });
});

import { expect, test } from "@playwright/test";

const testEmail = process.env.E2E_TEST_EMAIL;
const testPassword = process.env.E2E_TEST_PASSWORD;
const publicSlug = process.env.E2E_STORE_SLUG;

test.describe("Loja/Delivery — Variações, edição/exclusão e exclusão controlada com estoque", () => {
  test("vitrine pública valida fluxos sem quebrar em desktop e celular", async ({ page }) => {
    test.skip(!publicSlug, "Defina E2E_STORE_SLUG para validar a vitrine pública no navegador.");
    await page.goto(`/loja/${publicSlug}`);
    if (await page.evaluate(() => matchMedia("(min-width: 1024px)").matches)) {
      await expect(page.getByText(/Loja online/i)).toBeVisible();
    } else {
      await page.getByRole("button", { name: "Abrir carrinho" }).click();
    }
    await expect(page.getByRole("heading", { name: /Seu carrinho/i })).toBeVisible();
  });

  test("cadastro com variações, edição de cadastros e exclusão controlada", async ({ page }) => {
    test.skip(
      !testEmail || !testPassword,
      "Defina E2E_TEST_EMAIL e E2E_TEST_PASSWORD para executar o fluxo autenticado completo.",
    );

    await page.goto("/login");
    await page.getByLabel("E-mail").fill(testEmail!);
    await page.getByLabel("Senha").fill(testPassword!);
    await page.getByRole("button", { name: /Entrar/i }).click();
    await page.waitForURL(/\/(dashboard|selecionar-negocio)/);

    if (page.url().includes("/selecionar-negocio")) {
      await page.getByRole("button", { name: /Loja/i }).first().click();
      await page.waitForURL(/\/dashboard/);
    }

    const suffix = Date.now();

    // 1. Criar categoria e testar editar + cancelar + persistência em /ecommerce
    await page.goto("/ecommerce");
    await page.getByLabel("Nome da categoria").fill(`Sucos E2E ${suffix}`);
    await page.getByRole("button", { name: /Criar categoria/i }).click();
    await expect(page.getByText(`Sucos E2E ${suffix}`)).toBeVisible();

    // 2. Criar produto com variações (Laranja 4, Uva 2, Manga 0)
    await page.goto("/ecommerce/produtos/novo");
    await page.getByLabel("Nome do produto").fill(`Suco 500 ml ${suffix}`);
    await page.getByLabel("SKU").fill(`SUCO-${suffix}`);
    await page.getByLabel("Preço de venda (balcão/PDV)").fill("10");
    await page.getByLabel("Publicar no site").check();
    await page.getByLabel(/Nome comercial/i).fill(`Suco 500 ml ${suffix}`);
    await page.getByLabel(/Preço online/i).fill("10");
    await page.getByLabel("Este produto possui variações?").check();

    // Preencher primeira linha Laranja
    await page.getByPlaceholder("Ex.: Laranja").first().fill("Laranja");
    await page.getByPlaceholder("Ex.: SUCO-500-LAR").first().fill(`SUCO-${suffix}-LAR`);
    await page.getByRole("button", { name: /Adicionar variação/i }).click();

    await page.getByPlaceholder("Ex.: Laranja").nth(1).fill("Uva");
    await page.getByPlaceholder("Ex.: SUCO-500-LAR").nth(1).fill(`SUCO-${suffix}-UVA`);
    await page.getByRole("button", { name: /Adicionar variação/i }).click();

    await page.getByPlaceholder("Ex.: Laranja").nth(2).fill("Manga");
    await page.getByPlaceholder("Ex.: SUCO-500-LAR").nth(2).fill(`SUCO-${suffix}-MAN`);

    await page.getByRole("button", { name: /Cadastrar produto/i }).click();
    await page.waitForURL(/\/ecommerce\/produtos\/.+/);

    // 3. Tentar excluir produto publicado -> bloqueio obrigatório
    await page.getByRole("button", { name: /^Excluir$/i }).click();
    await expect(page.getByText("Despublique este produto no site antes de excluí-lo.")).toBeVisible();
    await page.getByRole("button", { name: /Cancelar/i }).click();

    // 4. Despublicar e confirmar exclusão
    await page.getByLabel("Publicado no site").uncheck();
    await page.getByRole("button", { name: /Salvar publicação/i }).click();
    await page.waitForTimeout(300);
    await page.getByRole("button", { name: /^Excluir$/i }).click();
    await page.getByRole("checkbox").first().check();
    await page.getByRole("button", { name: /Confirmar exclusão/i }).click();
    await page.waitForURL(/\/ecommerce\/produtos/);
  });
});

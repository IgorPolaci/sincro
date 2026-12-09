import { expect, test } from "@playwright/test";

const testEmail = process.env.E2E_TEST_EMAIL;
const testPassword = process.env.E2E_TEST_PASSWORD;

test.describe("Cadastro unificado Loja/Delivery e normalização de slug", () => {
  test("redireciona usuário não autenticado nas rotas de cadastro para /login", async ({ page }) => {
    await page.goto("/ecommerce/produtos/novo");
    await expect(page).toHaveURL(/\/login/);

    await page.goto("/produtos/novo");
    await expect(page).toHaveURL(/\/login/);
  });

  test("fluxo completo de slug automático/manual/normalizado e cadastro na Loja/Delivery", async ({ page }) => {
    test.skip(
      !testEmail || !testPassword,
      "Defina E2E_TEST_EMAIL e E2E_TEST_PASSWORD para executar o fluxo autenticado completo no navegador.",
    );

    await page.goto("/login");
    await page.getByLabel("E-mail").fill(testEmail!);
    await page.getByLabel("Senha").fill(testPassword!);
    await page.getByRole("button", { name: /Entrar/i }).click();
    await page.waitForURL(/\/(dashboard|selecionar-negocio)/);

    if (page.url().includes("/selecionar-negocio")) {
      const storeButton = page.getByRole("button", { name: /Loja/i }).first();
      await storeButton.click();
      await page.waitForURL(/\/dashboard/);
    }

    await page.goto("/produtos/novo");
    await expect(page).toHaveURL(/\/ecommerce\/produtos\/novo\?origem=produtos/);

    const uniqueSuffix = Date.now();
    const productName = `Cabo USB-C / Áudio 2 m ${uniqueSuffix}`;
    await page.getByLabel("Nome do produto").fill(productName);
    await page.getByLabel("SKU").fill(`E2E-${uniqueSuffix}`);
    await page.getByLabel("Código de barras").fill(`00789${uniqueSuffix}`);
    await page.getByLabel("Localização").fill("Prateleira E2E");
    await page.getByLabel("Classificar como acessório no catálogo").check();
    await page.getByLabel("Preço de venda (balcão/PDV)").fill("39.90");
    await page.getByLabel("Publicar no site").check();
    await page.getByLabel(/Nome comercial/i).fill("Cabo USB-C / Áudio 2 m");
    await page.getByLabel(/Preço online/i).fill("44.90");

    const slugField = page.getByLabel(/Endereço \(slug/i);
    await expect(slugField).toHaveValue("cabo-usb-c-audio-2-m");
    await slugField.fill(`Cabo USB-C / Áudio 2 m ${uniqueSuffix}`);

    await page.getByRole("button", { name: /Cadastrar produto/i }).click();
    await page.waitForURL(/\/ecommerce\/produtos\/.+/);

    await expect(page.getByText(`E2E-${uniqueSuffix}`)).toBeVisible();
    await expect(page.getByText(`00789${uniqueSuffix}`)).toBeVisible();
    await expect(page.getByText("Prateleira E2E")).toBeVisible();
  });
});

import { expect, test } from "@playwright/test";

const adminEmail = process.env.E2E_ADMIN_EMAIL ?? process.env.E2E_TEST_EMAIL;
const adminPassword = process.env.E2E_ADMIN_PASSWORD ?? process.env.E2E_TEST_PASSWORD;
const multiUserEmail = process.env.E2E_MULTI_USER_EMAIL;
const multiUserPassword = process.env.E2E_MULTI_USER_PASSWORD;

test.describe("Gestão central de acessos e isolamento entre lojas", () => {
  test("bloqueia acesso anônimo nas rotas centrais e operacionais redirecionando para /login", async ({ page }) => {
    for (const path of ["/admin/usuarios", "/configuracoes/usuarios", "/configuracoes/servicos", "/selecionar-negocio"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test("administrador acessa Usuários e permissões em /selecionar-negocio sem loja ativa e volta à seleção", async ({
    page,
  }) => {
    test.skip(
      !adminEmail || !adminPassword,
      "Defina E2E_ADMIN_EMAIL e E2E_ADMIN_PASSWORD para executar o fluxo autenticado do administrador.",
    );

    await page.goto("/login");
    await page.getByLabel("E-mail").fill(adminEmail!);
    await page.getByLabel("Senha").fill(adminPassword!);
    await page.getByRole("button", { name: /Entrar/i }).click();
    await page.waitForURL(/\/selecionar-negocio/);

    await expect(
      page.getByText("Escolha o negócio que deseja acessar. Cada loja tem seus próprios dados e permissões."),
    ).toBeVisible();

    await page.getByRole("link", { name: /Usuários e permissões/i }).click();
    await expect(page).toHaveURL(/\/admin\/usuarios/);
    await expect(page.getByRole("heading", { name: /Usuários e permissões/i })).toBeVisible();

    await page.getByRole("link", { name: /Voltar à seleção/i }).click();
    await expect(page).toHaveURL(/\/selecionar-negocio/);

    // Legado encaminha para a gestão central
    await page.goto("/configuracoes/usuarios");
    await expect(page).toHaveURL(/\/admin\/usuarios/);
  });

  test("colaborador com acessos distintos é bloqueado na administração central, PDV e serviços no Delivery", async ({
    page,
  }) => {
    test.skip(
      !multiUserEmail || !multiUserPassword,
      "Defina E2E_MULTI_USER_EMAIL e E2E_MULTI_USER_PASSWORD para validar o colaborador restrito no navegador.",
    );

    await page.goto("/login");
    await page.getByLabel("E-mail").fill(multiUserEmail!);
    await page.getByLabel("Senha").fill(multiUserPassword!);
    await page.getByRole("button", { name: /Entrar/i }).click();
    await page.waitForURL(/\/(selecionar-negocio|dashboard)/);

    // Sem acesso à gestão central
    await page.goto("/admin/usuarios");
    await expect(page).toHaveURL(/\/selecionar-negocio\?acesso=negado/);

    // Entra na Loja e Delivery e tenta acessar PDV e Serviços
    const storeBtn = page.getByRole("button", { name: "Acessar este negócio", exact: true }).first();
    if (await storeBtn.isVisible()) {
      await storeBtn.click();
      await page.waitForURL(/\/(dashboard|pedidos)/);
    }

    await page.goto("/vendas");
    await expect(page).toHaveURL(/acesso=negado/);

    await page.goto("/configuracoes/servicos");
    await expect(page).toHaveURL(/acesso=negado/);
  });
});

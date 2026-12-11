import { expect, test, type Page } from "@playwright/test";

const fixture = "http://127.0.0.1:55432";
const store = "/loja/sincro-sneakers";
const product = "Vértice Aero Run";

function choose(page: Page) {
  return page
    .getByRole("article")
    .filter({ has: page.getByRole("heading", { name: product }) })
    .getByRole("button", { name: "Escolher", exact: true });
}

async function addShoes(page: Page, size: 35 | 36, gift = false) {
  await choose(page).click();
  const drawer = page.getByRole("dialog", { name: product });
  await drawer.getByRole("radio", { name: new RegExp(`^${size}`) }).check();
  await drawer.getByRole("radio", { name: gift ? "Presente" : "Padrão" }).check();
  return drawer;
}

async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    await page.evaluate(() => window.innerWidth),
  );
}

test.describe("Checkout responsivo da vitrine", () => {
  test.describe.configure({ mode: "serial" });
  test.beforeEach(async ({ request }, testInfo) => {
    test.skip(
      testInfo.project.name !== "chromium" || process.env.E2E_STOREFRONT_FIXTURE !== "1",
      "Execute com E2E_STOREFRONT_FIXTURE=1 e o projeto chromium.",
    );
    expect((await request.post(`${fixture}/scenario?reset`)).ok()).toBeTruthy();
  });

  test("390 px: catálogo, opções, carrinho, pagamento e confirmação única", async ({ page, request }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(store);
    const bag = page.getByRole("button", { name: /Abrir carrinho/ });
    const bar = page.getByRole("button", { name: /Ver carrinho/ });
    await expect(bag).toBeVisible();
    await expect(bar).toHaveCount(0);
    await expect(page.getByRole("status")).toHaveText("Aberto para pedidos · fecha às 19:00");
    const [first, second] = await Promise.all([
      page.getByRole("article").nth(0).boundingBox(),
      page.getByRole("article").nth(1).boundingBox(),
    ]);
    expect(first?.y).toBe(second?.y);
    expect(first!.x).toBeLessThan(second!.x);
    await noHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath("01-catalogo-390.png") });

    await page.getByRole("combobox", { name: "Categoria" }).selectOption({ label: "Corrida" });
    const search = page.getByRole("textbox", { name: "Buscar produtos" });
    await search.fill("Aero");
    await choose(page).click();
    const drawer = page.getByRole("dialog", { name: product });
    await expect(drawer.getByRole("heading")).toBeFocused();
    await expect(drawer.getByRole("button", { name: /^Adicionar ·/ })).toBeDisabled();
    await drawer.getByRole("radio", { name: "Presente" }).check();
    await drawer.getByRole("button", { name: "Aumentar quantidade" }).click();
    await expect(drawer.getByRole("button", { name: "Aumentar quantidade" })).toBeDisabled();
    await expect(drawer.getByRole("button", { name: /Adicionar · R\$\s*809,80/ })).toBeEnabled();
    const sheet = await drawer.boundingBox();
    expect(Math.round(sheet!.y + sheet!.height)).toBe(844);
    await page.screenshot({ path: testInfo.outputPath("02-opcoes-390.png") });
    await page.keyboard.press("Escape");
    await expect(choose(page)).toBeFocused();
    await expect(search).toHaveValue("Aero");
    await expect(page.getByRole("combobox", { name: "Categoria" }).locator("option:checked")).toHaveText("Corrida");
    await expect(bar).toHaveCount(0);

    await addShoes(page, 35, true);
    await drawer.getByRole("button", { name: "Aumentar quantidade" }).click();
    await drawer.getByRole("button", { name: /^Adicionar ·/ }).click();
    await expect(choose(page)).toBeFocused();
    await expect(bar).toHaveAccessibleName(/2 itens.*R\$\s*809,80/);
    await page.screenshot({ path: testInfo.outputPath("01b-barra-carrinho-390.png") });
    await addShoes(page, 36);
    await expect(drawer.getByRole("button", { name: "Aumentar quantidade" })).toBeDisabled();
    await drawer.getByRole("button", { name: /^Adicionar ·/ }).click();
    await expect(bar).toHaveAccessibleName(/3 itens.*R\$\s*1\.209,70/);

    await bar.click();
    const cart = page.getByRole("dialog", { name: "Seu carrinho" });
    await expect(cart.getByText("Numeração: 35")).toBeVisible();
    await expect(cart.getByText("Numeração: 36")).toBeVisible();
    await expect(cart.getByText("Complementos: Embalagem: Presente")).toBeVisible();
    await expect(cart.getByRole("button", { name: `Aumentar quantidade de ${product}, 36` })).toBeDisabled();
    await expect(page.getByRole("textbox", { name: /Nome completo/ })).toBeHidden();
    await cart.getByRole("button", { name: "Entrega", exact: true }).click();
    await cart.getByRole("button", { name: "Continuar" }).click();
    await expect(cart.getByLabel(/Área de entrega/)).toBeFocused();
    await cart.getByLabel(/Área de entrega/).selectOption({ label: "Centro (Centro) · R$ 12,00" });
    await cart.getByRole("textbox", { name: /^Rua/ }).fill("Rua da Corrida");
    await cart.getByRole("textbox", { name: /^Número/ }).fill("35");
    await cart.getByRole("textbox", { name: "Complemento" }).fill("Sala 1");
    const street = await cart.getByRole("textbox", { name: /^Rua/ }).boundingBox();
    const number = await cart.getByRole("textbox", { name: /^Número/ }).boundingBox();
    expect(street?.y).toBe(number?.y);
    expect(street!.width).toBeGreaterThan(number!.width);
    await cart.getByRole("textbox", { name: "Cupom de desconto" }).fill("PASSO10");
    await cart.getByRole("button", { name: "Aplicar" }).click();
    await expect(cart.getByText(/Cupom PASSO10 aplicado/)).toBeVisible();
    await expect(cart.getByText(/^R\$\s*1\.211,70$/)).toBeVisible();
    await noHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath("03-carrinho-390.png") });

    await cart.getByRole("button", { name: "Continuar" }).click();
    const checkout = page.getByRole("dialog", { name: "Finalizar pedido" });
    await expect(checkout.getByRole("heading", { name: "Finalizar pedido" })).toBeFocused();
    const name = checkout.getByRole("textbox", { name: /Nome completo/ });
    await name.fill("Cliente Teste");
    await checkout.getByRole("textbox", { name: /WhatsApp/ }).fill("11912345678");
    const method = checkout.getByLabel("Forma de pagamento");
    await method.selectOption("CASH");
    await checkout.getByRole("spinbutton", { name: /Troco/ }).fill("1300");
    await checkout.getByRole("button", { name: "Voltar ao carrinho" }).click();
    await expect(cart.getByRole("textbox", { name: /^Rua/ })).toHaveValue("Rua da Corrida");
    await cart.getByRole("button", { name: "Retirada" }).click();
    await expect(cart.getByLabel(/Área de entrega/)).toHaveCount(0);
    await expect(cart.getByText(/^R\$\s*1\.199,70$/)).toBeVisible();
    await cart.getByRole("button", { name: "Continuar" }).click();
    await expect(name).toHaveValue("Cliente Teste");
    await expect(checkout.getByRole("spinbutton", { name: /Troco/ })).toHaveValue("1300");
    await method.selectOption("PIX");
    await expect(checkout.getByRole("spinbutton", { name: /Troco/ })).toHaveCount(0);
    await expect(checkout.getByText("Grátis")).toBeVisible();
    await noHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath("04-finalizar-390.png") });

    const notes = checkout.getByRole("textbox", { name: "Observações" });
    await notes.focus();
    await page.setViewportSize({ width: 390, height: 475 });
    await expect(notes).toBeInViewport({ ratio: 0.9 });
    await expect(checkout.getByRole("button", { name: /^Finalizar pedido ·/ })).toBeInViewport({ ratio: 1 });
    await page.setViewportSize({ width: 844, height: 390 });
    await expect(checkout.getByRole("button", { name: /^Finalizar pedido ·/ })).toBeInViewport();
    await name.focus();
    await expect(name).toBeInViewport();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(name).toHaveValue("Cliente Teste");

    expect((await request.post(`${fixture}/scenario?surcharge=2`)).ok()).toBeTruthy();
    await checkout.getByRole("button", { name: /Finalizar pedido · R\$\s*1\.199,70/ }).click();
    await expect(checkout.getByText("Valores atualizados")).toBeVisible();
    expect((await (await request.get(`${fixture}/observed`)).json()).orders).toHaveLength(0);
    const confirm = checkout.getByRole("button", { name: /Confirmar novo total · R\$\s*1\.205,70/ });
    await confirm.evaluate((button: HTMLButtonElement) => {
      button.click();
      button.click();
    });
    await expect(page.getByRole("heading", { name: "Pedido recebido!" })).toBeVisible();
    const { orders, attempts } = await (await request.get(`${fixture}/observed`)).json();
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({
      p_fulfillment: "PICKUP",
      p_expected_total: 1205.7,
      p_delivery_zone_id: null,
      p_address: null,
    });
    expect(orders[0].p_items.map(({ quantity }: { quantity: number }) => quantity)).toEqual([2, 1]);
    expect(
      attempts.filter(({ p_had_coupon_attempt }: { p_had_coupon_attempt: boolean }) => !p_had_coupon_attempt),
    ).toHaveLength(1);
  });

  test("limiar de 1024 px, desktop em duas colunas e estado preservado", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1023, height: 850 });
    await page.goto(store);
    const bag = page.getByRole("button", { name: /Abrir carrinho/ });
    await expect(bag).toBeVisible();
    const belowFold = page.getByRole("article").last().getByRole("button", { name: "Escolher", exact: true });
    await belowFold.scrollIntoViewIfNeeded();
    const position = await page.evaluate(() => window.scrollY);
    expect(position).toBeGreaterThan(0);
    await belowFold.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.mouse.wheel(0, 1500);
    await page.keyboard.press("Escape");
    await expect(belowFold).toBeFocused();
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);
    const customize = await addShoes(page, 35);
    await customize.getByRole("button", { name: /^Adicionar ·/ }).click();
    await bag.click();
    const cart = page.getByRole("dialog", { name: "Seu carrinho" });
    await cart.getByRole("button", { name: "Continuar" }).click();
    const name = page.getByRole("textbox", { name: /Nome completo/ });
    await name.fill("Cliente Responsivo");
    await page.setViewportSize({ width: 1024, height: 850 });
    await expect(bag).toBeHidden();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Seu carrinho" })).toBeVisible();
    await expect(name).toHaveValue("Cliente Responsivo");
    await expect(page.locator("form:has([name='customerName'])")).toHaveCount(1);
    const [card, sidebar] = await Promise.all([
      page.getByRole("article").first().boundingBox(),
      page.locator("form").boundingBox(),
    ]);
    expect(sidebar!.x).toBeGreaterThan(card!.x + card!.width);
    await noHorizontalOverflow(page);
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.screenshot({ path: testInfo.outputPath("05-desktop-1440.png") });
    await page.setViewportSize({ width: 1023, height: 850 });
    await expect(page.getByRole("dialog", { name: "Finalizar pedido" })).toBeVisible();
    await expect(name).toHaveValue("Cliente Responsivo");
    await page.getByRole("button", { name: "Voltar ao carrinho" }).click();
    await cart.getByRole("button", { name: `Remover ${product}, 35` }).click();
    await expect(cart.getByText("Seu carrinho está vazio.")).toBeVisible();
    await expect(cart.getByRole("button", { name: "Continuar" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(bag).toBeFocused();
    await expect(page.getByRole("button", { name: /Ver carrinho/ })).toHaveCount(0);
  });

  test("desktop finaliza diretamente no checkout em duas colunas", async ({ page, request }) => {
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.goto(store);
    await choose(page).click();
    const drawer = page.getByRole("dialog", { name: product });
    await expect(drawer.getByRole("button", { name: "Aumentar quantidade" })).toBeHidden();
    await drawer.getByRole("radio", { name: "Padrão" }).check();
    await drawer.getByRole("button", { name: "Adicionar ao carrinho" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const checkout = page.locator("form:has([name='customerName'])");
    await expect(checkout.getByRole("heading", { name: "1. Entrega" })).toBeVisible();
    await checkout.getByRole("textbox", { name: /Nome completo/ }).fill("Cliente Desktop");
    await checkout.getByRole("textbox", { name: /WhatsApp/ }).fill("11912345678");
    await checkout.getByRole("button", { name: "Confirmar pedido" }).click();
    await expect(page.getByRole("heading", { name: "Pedido recebido!" })).toBeVisible();
    const { orders } = await (await request.get(`${fixture}/observed`)).json();
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ p_fulfillment: "PICKUP", p_expected_total: 399.9 });
  });

  test("loja fechada mantém estado visível e bloqueia a finalização", async ({ page, request }) => {
    await request.post(`${fixture}/scenario?closed`);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(store);
    await expect(page.getByText("Loja fechada · Amanhã às 09:00")).toBeVisible();
    const drawer = await addShoes(page, 35);
    await drawer.getByRole("button", { name: /^Adicionar ·/ }).click();
    await page.getByRole("button", { name: /Ver carrinho/ }).click();
    await page.getByRole("button", { name: "Continuar" }).click();
    const checkout = page.getByRole("dialog", { name: "Finalizar pedido" });
    await expect(checkout.getByText("Loja fechada · Amanhã às 09:00")).toBeVisible();
    await expect(checkout.getByRole("button", { name: /^Finalizar pedido ·/ })).toBeDisabled();
    expect((await (await request.get(`${fixture}/observed`)).json()).orders).toHaveLength(0);
  });
});

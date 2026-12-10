import { expect, test } from "@playwright/test";

const STORE_HOST = "connectpood.com.br";
const STORE_WWW = "www.connectpood.com.br";
const MH_HOST = "mhcelulares.com.br";
const MH_WWW = "www.mhcelulares.com.br";
const APP_HOST = "app.mhcelulares.com.br";
const DELIVERY_APP_HOST = "app.connectpood.com.br";

function hostHeaders(host: string) {
  return { Host: host };
}

test.describe("Multi-domain routing & host isolation", () => {
  test("redirects www of each brand via HTTPS preserving path and query", async ({ request }) => {
    const storeWww = await request.get("/produtos?ref=insta&item=42", {
      headers: hostHeaders(STORE_WWW),
      maxRedirects: 0,
    });
    expect(storeWww.status()).toBe(308);
    expect(storeWww.headers().location).toBe(`https://${STORE_HOST}/produtos?ref=insta&item=42`);
    expect(storeWww.headers().vary).toContain("Host");

    const mhWww = await request.get("/acompanhar/0123456789abcdef?origem=whatsapp", {
      headers: hostHeaders(MH_WWW),
      maxRedirects: 0,
    });
    expect(mhWww.status()).toBe(308);
    expect(mhWww.headers().location).toBe(`https://${MH_HOST}/acompanhar/0123456789abcdef?origem=whatsapp`);
    expect(mhWww.headers().vary).toContain("Host");
  });

  test("connectpood.com.br keeps root domain in browser and blocks foreign catalogs & panel routes", async ({
    request,
  }) => {
    const rootRes = await request.get("/", {
      headers: hostHeaders(STORE_HOST),
      maxRedirects: 0,
    });
    expect([200, 404]).toContain(rootRes.status());
    expect(rootRes.headers().location).toBeUndefined();
    expect(rootRes.headers().vary).toContain("Host");

    const foreignCatalog = await request.get("/loja/catalogo-alheio", {
      headers: hostHeaders(STORE_HOST),
      maxRedirects: 0,
    });
    expect(foreignCatalog.status()).toBe(404);

    const canonicalStoreRedirect = await request.get("/loja/connect-pood-test?cupom=10", {
      headers: hostHeaders(STORE_HOST),
      maxRedirects: 0,
    });
    expect(canonicalStoreRedirect.status()).toBe(308);
    const canonicalLocation = new URL(canonicalStoreRedirect.headers().location ?? "http://invalid.invalid");
    expect(canonicalLocation.hostname).toBe(STORE_HOST);
    expect(`${canonicalLocation.pathname}${canonicalLocation.search}`).toBe("/?cupom=10");

    for (const blockedPath of ["/login", "/recuperar-senha", "/dashboard", "/admin/usuarios", "/acompanhar/0123456789abcdef"]) {
      const blocked = await request.get(blockedPath, {
        headers: hostHeaders(STORE_HOST),
        maxRedirects: 0,
      });
      expect(blocked.status(), `Expected 404 for ${blockedPath} on ${STORE_HOST}`).toBe(404);
    }

    const blockedPost = await request.post("/login", {
      headers: { ...hostHeaders(STORE_HOST), Origin: `https://${STORE_HOST}` },
      maxRedirects: 0,
      data: { email: "admin@test.com", password: "secret" },
    });
    expect(blockedPost.status()).toBe(404);

    const csrfMismatch = await request.post("/", {
      headers: {
        ...hostHeaders(STORE_HOST),
        Origin: "https://evil.example.com",
        "Next-Action": "fake-action-id",
        "Content-Type": "text/plain;charset=UTF-8",
      },
      maxRedirects: 0,
      data: "[]",
    });
    expect([403, 404]).toContain(csrfMismatch.status());
  });

  test("mhcelulares.com.br renders public tracking lookup at root and isolates other surfaces", async ({
    request,
  }) => {
    const rootRes = await request.get("/", {
      headers: hostHeaders(MH_HOST),
      maxRedirects: 0,
    });
    expect(rootRes.status()).toBe(200);
    expect(rootRes.headers().location).toBeUndefined();
    expect(rootRes.headers().vary).toContain("Host");
    const html = await rootRes.text();
    expect(html).toContain("MH Informática e Celulares");
    expect(html).toContain("Link ou código de acompanhamento");

    const invalidToken = await request.get("/acompanhar/token-invalido", {
      headers: hostHeaders(MH_HOST),
      maxRedirects: 0,
    });
    expect(invalidToken.status()).toBe(404);

    for (const blockedPath of ["/login", "/dashboard", "/loja/connect-pood", "/pedido/PED123"]) {
      const blocked = await request.get(blockedPath, {
        headers: hostHeaders(MH_HOST),
        maxRedirects: 0,
      });
      expect(blocked.status(), `Expected 404 for ${blockedPath} on ${MH_HOST}`).toBe(404);
    }
  });

  test("app.mhcelulares.com.br centralizes panel/auth and safely redirects legacy tracking links", async ({
    request,
  }) => {
    const rootRes = await request.get("/", {
      headers: hostHeaders(APP_HOST),
      maxRedirects: 0,
    });
    expect([302, 307]).toContain(rootRes.status());
    expect(rootRes.headers().location).toContain("/login");

    const loginRes = await request.get("/login", {
      headers: hostHeaders(APP_HOST),
      maxRedirects: 0,
    });
    expect(loginRes.status()).toBe(200);

    const recoveryRes = await request.get("/recuperar-senha", {
      headers: hostHeaders(APP_HOST),
      maxRedirects: 0,
    });
    expect(recoveryRes.status()).toBe(200);

    const resetRes = await request.get("/redefinir-senha", {
      headers: hostHeaders(APP_HOST),
      maxRedirects: 0,
    });
    expect(resetRes.status()).toBe(200);

    // Open-redirect guard on auth callback
    const confirmSafe = await request.get("/auth/confirm?next=//evil.example.com", {
      headers: hostHeaders(APP_HOST),
      maxRedirects: 0,
    });
    expect([302, 307]).toContain(confirmSafe.status());
    expect(confirmSafe.headers().location).toContain("/recuperar-senha?erro=link");
    expect(confirmSafe.headers().location).not.toContain("evil.example.com");

    // Legacy tracking link on panel redirects to canonical MH public origin
    const legacyTracking = await request.get("/acompanhar/0123456789abcdef?origem=legacy", {
      headers: hostHeaders(APP_HOST),
      maxRedirects: 0,
    });
    expect(legacyTracking.status()).toBe(308);
    expect(legacyTracking.headers().location).toBe(`https://${MH_HOST}/acompanhar/0123456789abcdef?origem=legacy`);

    const legacyDelivery = await request.get("/ecommerce?tab=products", {
      headers: hostHeaders(APP_HOST),
      maxRedirects: 0,
    });
    expect(legacyDelivery.status()).toBe(308);
    expect(legacyDelivery.headers().location).toBe(`https://${DELIVERY_APP_HOST}/ecommerce?tab=products`);
  });

  test("dedicated Delivery panel keeps central auth and Connect Pood metadata", async ({ request }) => {
    const root = await request.get("/", {
      headers: hostHeaders(DELIVERY_APP_HOST),
      maxRedirects: 0,
    });
    expect([302, 307]).toContain(root.status());
    expect(root.headers().location).toBe(`https://${APP_HOST}/login`);

    const login = await request.get("/login", {
      headers: hostHeaders(DELIVERY_APP_HOST),
      maxRedirects: 0,
    });
    expect(login.status()).toBe(308);
    expect(login.headers().location).toBe(`https://${APP_HOST}/login`);

    const icon = await request.get("/brand/cp-mark.svg", {
      headers: hostHeaders(DELIVERY_APP_HOST),
      maxRedirects: 0,
    });
    expect(icon.status()).toBe(200);
    expect(await icon.text()).toContain("Connect Pood");
  });

  test("preserves localhost, legacy allowed hosts, static assets & blocks unknown hosts", async ({
    request,
  }) => {
    const localLogin = await request.get("/login", { maxRedirects: 0 });
    expect(localLogin.status()).toBe(200);

    const localLookup = await request.get("/acompanhar", { maxRedirects: 0 });
    expect(localLookup.status()).toBe(200);

    const legacyLogin = await request.get("/login", {
      headers: hostHeaders("sincro.mh.workers.dev"),
      maxRedirects: 0,
    });
    expect(legacyLogin.status()).toBe(200);

    const legacyTracking = await request.get("/acompanhar", {
      headers: hostHeaders("sincro.mh.workers.dev"),
      maxRedirects: 0,
    });
    expect(legacyTracking.status()).toBe(200);

    for (const assetHost of [MH_HOST, APP_HOST]) {
      const assetRes = await request.get("/brand/mh-logo.png", {
        headers: hostHeaders(assetHost),
        maxRedirects: 0,
      });
      expect(assetRes.status(), `Expected 200 for /brand/mh-logo.png on ${assetHost}`).toBe(200);
    }

    const unknownHost = await request.get("/", {
      headers: hostHeaders("unknown.example.com"),
      maxRedirects: 0,
    });
    expect(unknownHost.status()).toBe(404);
  });
});

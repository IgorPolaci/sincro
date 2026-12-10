import { describe, expect, it } from "vitest";
import {
  classifyHost,
  evaluateHostRoutePolicy,
  getPublicOrderUrl,
  getPublicStoreUrl,
  resolveRequestHost,
  sanitizeInternalRedirectPath,
  type DomainConfig,
} from "./domains";

const prodConfig: DomainConfig = {
  appOrigin: "https://app.mhcelulares.com.br",
  appHost: "app.mhcelulares.com.br",
  deliveryAppOrigin: "https://app.connectpood.com.br",
  deliveryAppHost: "app.connectpood.com.br",
  mhOrigin: "https://mhcelulares.com.br",
  mhHost: "mhcelulares.com.br",
  storeOrigin: "https://connectpood.com.br",
  storeHost: "connectpood.com.br",
  storeCatalogSlug: "connect-pood-oficial",
  storeOrganizationId: "11111111-1111-4111-8111-111111111111",
  storeBusinessUnitId: "22222222-2222-4222-8222-222222222222",
  legacyAllowedHosts: ["sincro.mh.workers.dev"],
  trustedProxyHosts: [],
};

describe("domain classification and route policy", () => {
  it("classifies storefront, MH public, panel, www redirects, local/legacy, and unknown hosts", () => {
    expect(classifyHost("connectpood.com.br", prodConfig)).toEqual({
      kind: "STORE",
      host: "connectpood.com.br",
    });
    expect(classifyHost("WWW.CONNECTPOOD.COM.BR:443", prodConfig)).toEqual({
      kind: "WWW_REDIRECT",
      host: "www.connectpood.com.br",
      canonicalHost: "connectpood.com.br",
      targetOrigin: "https://connectpood.com.br",
      brand: "STORE",
    });
    expect(classifyHost("mhcelulares.com.br", prodConfig)).toEqual({
      kind: "MH_PUBLIC",
      host: "mhcelulares.com.br",
    });
    expect(classifyHost("www.mhcelulares.com.br", prodConfig)).toEqual({
      kind: "WWW_REDIRECT",
      host: "www.mhcelulares.com.br",
      canonicalHost: "mhcelulares.com.br",
      targetOrigin: "https://mhcelulares.com.br",
      brand: "MH_PUBLIC",
    });
    expect(classifyHost("app.mhcelulares.com.br", prodConfig)).toEqual({
      kind: "APP",
      host: "app.mhcelulares.com.br",
    });
    expect(classifyHost("localhost:3000", prodConfig)).toEqual({
      kind: "LEGACY_LOCAL",
      host: "localhost",
    });
    expect(classifyHost("127.0.0.1:8787", prodConfig)).toEqual({
      kind: "LEGACY_LOCAL",
      host: "127.0.0.1",
    });
    expect(classifyHost("sincro.mh.workers.dev", prodConfig)).toEqual({
      kind: "LEGACY_LOCAL",
      host: "sincro.mh.workers.dev",
    });
    expect(classifyHost("attacker.example.com", prodConfig)).toEqual({
      kind: "UNKNOWN",
      host: "attacker.example.com",
    });
  });

  it("redirects www of each brand via HTTPS preserving path and query without loops", () => {
    const storeWww = classifyHost("www.connectpood.com.br", prodConfig);
    expect(evaluateHostRoutePolicy(storeWww, "/pedido/ABC123", "?ref=ig&x=1", prodConfig)).toEqual({
      action: "redirect",
      status: 308,
      destination: "https://connectpood.com.br/pedido/ABC123?ref=ig&x=1",
    });

    const mhWww = classifyHost("www.mhcelulares.com.br", prodConfig);
    expect(evaluateHostRoutePolicy(mhWww, "/acompanhar/0123456789abcdef", "?origem=wa", prodConfig)).toEqual({
      action: "redirect",
      status: 308,
      destination: "https://mhcelulares.com.br/acompanhar/0123456789abcdef?origem=wa",
    });

    // Guard against redirect loops if canonicalHost were misconfigured as www.*
    const safeNoLoop = evaluateHostRoutePolicy(
      {
        kind: "WWW_REDIRECT",
        host: "www.mhcelulares.com.br",
        canonicalHost: "www.mhcelulares.com.br",
        targetOrigin: "https://www.mhcelulares.com.br",
        brand: "MH_PUBLIC",
      },
      "/",
      "",
      prodConfig,
    );
    expect(safeNoLoop).toEqual({ action: "allow", requireAuth: false });
  });

  it("rewrites connectpood.com.br root to configured slug and blocks foreign catalogs & admin routes", () => {
    const store = classifyHost("connectpood.com.br", prodConfig);
    expect(evaluateHostRoutePolicy(store, "/", "", prodConfig)).toEqual({
      action: "rewrite",
      pathname: "/loja/connect-pood-oficial",
    });
    expect(evaluateHostRoutePolicy(store, "/loja/connect-pood-oficial", "?cupom=VIP", prodConfig, "GET")).toEqual({
      action: "redirect",
      status: 308,
      destination: "/?cupom=VIP",
    });
    expect(evaluateHostRoutePolicy(store, "/loja/connect-pood-oficial", "", prodConfig, "POST")).toEqual({
      action: "allow",
      requireAuth: false,
    });
    expect(evaluateHostRoutePolicy(store, "/loja/outra-loja", "", prodConfig)).toEqual({
      action: "not_found",
    });
    expect(evaluateHostRoutePolicy(store, "/pedido/ABC123", "", prodConfig)).toEqual({
      action: "allow",
      requireAuth: false,
    });
    expect(evaluateHostRoutePolicy(store, "/login", "", prodConfig)).toEqual({ action: "not_found" });
    expect(evaluateHostRoutePolicy(store, "/dashboard", "", prodConfig)).toEqual({ action: "not_found" });
    expect(evaluateHostRoutePolicy(store, "/acompanhar/0123456789abcdef", "", prodConfig)).toEqual({
      action: "not_found",
    });

    // Fail closed if STORE_CATALOG_SLUG is missing (never deduce slug from domain)
    const missingSlugConfig: DomainConfig = { ...prodConfig, storeCatalogSlug: null };
    expect(evaluateHostRoutePolicy(store, "/", "", missingSlugConfig)).toEqual({ action: "not_found" });
  });

  it("restricts mhcelulares.com.br to MH tracking lookup & /acompanhar/[token]", () => {
    const mh = classifyHost("mhcelulares.com.br", prodConfig);
    expect(evaluateHostRoutePolicy(mh, "/", "", prodConfig)).toEqual({
      action: "rewrite",
      pathname: "/acompanhar",
    });
    expect(evaluateHostRoutePolicy(mh, "/acompanhar", "", prodConfig)).toEqual({
      action: "allow",
      requireAuth: false,
    });
    expect(evaluateHostRoutePolicy(mh, "/acompanhar/0123456789abcdef", "", prodConfig)).toEqual({
      action: "allow",
      requireAuth: false,
    });
    expect(evaluateHostRoutePolicy(mh, "/acompanhar/token-invalido", "", prodConfig)).toEqual({
      action: "not_found",
    });
    expect(evaluateHostRoutePolicy(mh, "/acompanhar/0123456789abcdef/extra", "", prodConfig)).toEqual({
      action: "not_found",
    });
    expect(evaluateHostRoutePolicy(mh, "/login", "", prodConfig)).toEqual({ action: "not_found" });
    expect(evaluateHostRoutePolicy(mh, "/loja/connect-pood-oficial", "", prodConfig)).toEqual({ action: "not_found" });
    expect(evaluateHostRoutePolicy(mh, "/pedido/ABC123", "", prodConfig)).toEqual({ action: "not_found" });
  });

  it("centralizes panel and redirects legacy public paths on app.mhcelulares.com.br", () => {
    const app = classifyHost("app.mhcelulares.com.br", prodConfig);
    expect(evaluateHostRoutePolicy(app, "/login", "", prodConfig)).toEqual({
      action: "allow",
      requireAuth: false,
    });
    expect(evaluateHostRoutePolicy(app, "/redefinir-senha", "", prodConfig)).toEqual({
      action: "allow",
      requireAuth: false,
    });
    expect(evaluateHostRoutePolicy(app, "/dashboard", "", prodConfig)).toEqual({
      action: "allow",
      requireAuth: true,
    });
    expect(evaluateHostRoutePolicy(app, "/acompanhar/0123456789abcdef", "?x=1", prodConfig)).toEqual({
      action: "redirect",
      status: 308,
      destination: "https://mhcelulares.com.br/acompanhar/0123456789abcdef?x=1",
    });
    expect(evaluateHostRoutePolicy(app, "/loja/connect-pood-oficial", "", prodConfig)).toEqual({
      action: "redirect",
      status: 308,
      destination: "https://connectpood.com.br/",
    });
  });

  it("ignores untrusted X-Forwarded-Host headers", () => {
    const untrustedHeaders = new Headers({
      host: "app.mhcelulares.com.br",
      "x-forwarded-host": "evil.attacker.com",
    });
    expect(resolveRequestHost(untrustedHeaders, undefined, prodConfig)).toBe("app.mhcelulares.com.br");

    const knownForwardedHeaders = new Headers({
      host: "sincro.mh.workers.dev",
      "x-forwarded-host": "connectpood.com.br",
    });
    expect(resolveRequestHost(knownForwardedHeaders, undefined, prodConfig)).toBe("connectpood.com.br");
  });

  it("sanitizes auth confirmation redirect paths against open redirects", () => {
    expect(sanitizeInternalRedirectPath("/redefinir-senha")).toBe("/redefinir-senha");
    expect(sanitizeInternalRedirectPath("/dashboard?tab=1")).toBe("/dashboard?tab=1");
    expect(sanitizeInternalRedirectPath("//evil.com")).toBe("/redefinir-senha");
    expect(sanitizeInternalRedirectPath("https://evil.com")).toBe("/redefinir-senha");
    expect(sanitizeInternalRedirectPath("/\\evil.com")).toBe("/redefinir-senha");
    expect(sanitizeInternalRedirectPath("")).toBe("/redefinir-senha");
  });

  it("builds store and order links respecting STORE_PUBLIC_URL when configured", () => {
    const prevStoreUrl = process.env.STORE_PUBLIC_URL;
    const prevPublicStoreUrl = process.env.NEXT_PUBLIC_STORE_URL;
    const prevSlug = process.env.STORE_CATALOG_SLUG;
    try {
      process.env.STORE_PUBLIC_URL = "https://connectpood.com.br";
      process.env.NEXT_PUBLIC_STORE_URL = "https://connectpood.com.br";
      process.env.STORE_CATALOG_SLUG = "connect-pood-oficial";

      expect(getPublicStoreUrl("connect-pood-oficial")).toBe("https://connectpood.com.br/");
      expect(getPublicStoreUrl("outra-loja")).toBe("/loja/outra-loja");
      expect(getPublicOrderUrl("ABC123")).toBe("https://connectpood.com.br/pedido/ABC123");

      delete process.env.STORE_PUBLIC_URL;
      delete process.env.NEXT_PUBLIC_STORE_URL;
      expect(getPublicStoreUrl("connect-pood-oficial")).toBe("/loja/connect-pood-oficial");
      expect(getPublicOrderUrl("ABC123")).toBe("/pedido/ABC123");
    } finally {
      if (prevStoreUrl === undefined) delete process.env.STORE_PUBLIC_URL;
      else process.env.STORE_PUBLIC_URL = prevStoreUrl;
      if (prevPublicStoreUrl === undefined) delete process.env.NEXT_PUBLIC_STORE_URL;
      else process.env.NEXT_PUBLIC_STORE_URL = prevPublicStoreUrl;
      if (prevSlug === undefined) delete process.env.STORE_CATALOG_SLUG;
      else process.env.STORE_CATALOG_SLUG = prevSlug;
    }
  });
});

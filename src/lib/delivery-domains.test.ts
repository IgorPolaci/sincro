import { describe, expect, it } from "vitest";
import { classifyHost, evaluateHostRoutePolicy, type DomainConfig } from "./domains";

const config: DomainConfig = {
  appOrigin: "https://app.mhcelulares.com.br",
  appHost: "app.mhcelulares.com.br",
  deliveryAppOrigin: "https://app.connectpood.com.br",
  deliveryAppHost: "app.connectpood.com.br",
  mhOrigin: "https://mhcelulares.com.br",
  mhHost: "mhcelulares.com.br",
  storeOrigin: "https://connectpood.com.br",
  storeHost: "connectpood.com.br",
  storeCatalogSlug: "connect-pood-oficial",
  storeOrganizationId: null,
  storeBusinessUnitId: null,
  legacyAllowedHosts: ["sincro.igorpolaci88.workers.dev"],
  trustedProxyHosts: [],
};

describe("Delivery administrative domain", () => {
  it("classifies app.connectpood.com.br as the Delivery panel", () => {
    expect(classifyHost("app.connectpood.com.br", config)).toEqual({
      kind: "DELIVERY_APP",
      host: "app.connectpood.com.br",
    });
  });

  it("moves legacy Delivery paths to the dedicated host preserving query", () => {
    const classification = classifyHost("app.mhcelulares.com.br", config);
    expect(evaluateHostRoutePolicy(classification, "/ecommerce", "?tab=products", config)).toEqual({
      action: "redirect",
      status: 308,
      destination: "https://app.connectpood.com.br/ecommerce?tab=products",
    });
  });

  it("keeps central login and selection on the MH panel", () => {
    const classification = classifyHost("app.connectpood.com.br", config);
    expect(evaluateHostRoutePolicy(classification, "/selecionar-negocio", "", config)).toEqual({
      action: "redirect",
      status: 308,
      destination: "https://app.mhcelulares.com.br/selecionar-negocio",
    });
  });
});

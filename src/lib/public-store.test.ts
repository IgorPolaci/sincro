import { afterEach, describe, expect, it, vi } from "vitest";
import { headers } from "next/headers";
import { assertPanelActionAllowed, validatePublicStoreAccessForContext } from "./public-store";

vi.mock("next/headers", () => ({ headers: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

describe("public store domain binding guard", () => {
  it("accepts order management on the Delivery panel and blocks the public storefront", async () => {
    vi.stubEnv("DELIVERY_APP_URL", "https://app.connectpood.com.br");
    vi.stubEnv("STORE_PUBLIC_URL", "https://connectpood.com.br");
    vi.mocked(headers).mockResolvedValue(new Headers({ host: "app.connectpood.com.br" }));
    await expect(assertPanelActionAllowed()).resolves.toEqual({ ok: true });

    vi.mocked(headers).mockResolvedValue(new Headers({ host: "connectpood.com.br" }));
    await expect(assertPanelActionAllowed()).resolves.toMatchObject({ ok: false });
  });

  it("allows matching slug and verified org/unit binding on STORE host", async () => {
    const verifyBinding = vi.fn().mockResolvedValue(true);
    const result = await validatePublicStoreAccessForContext({
      surface: "STORE",
      boundSlug: "connect-pood",
      organizationId: "11111111-1111-4111-8111-111111111111",
      businessUnitId: "22222222-2222-4222-8222-222222222222",
      requestedSlug: "connect-pood",
      verifyBinding,
    });

    expect(result).toEqual({ ok: true, slug: "connect-pood" });
    expect(verifyBinding).toHaveBeenCalledWith({
      slug: "connect-pood",
      organizationId: "11111111-1111-4111-8111-111111111111",
      businessUnitId: "22222222-2222-4222-8222-222222222222",
    });
  });

  it("blocks tampered payload slugs for foreign catalogs on STORE host", async () => {
    const verifyBinding = vi.fn();
    const result = await validatePublicStoreAccessForContext({
      surface: "STORE",
      boundSlug: "connect-pood",
      organizationId: "11111111-1111-4111-8111-111111111111",
      businessUnitId: "22222222-2222-4222-8222-222222222222",
      requestedSlug: "outra-organizacao",
      verifyBinding,
    });

    expect(result).toMatchObject({ ok: false, reason: "CATALOG_MISMATCH" });
    expect(verifyBinding).not.toHaveBeenCalled();
  });

  it("fails closed when STORE host has no configured STORE_CATALOG_SLUG", async () => {
    const result = await validatePublicStoreAccessForContext({
      surface: "STORE",
      boundSlug: null,
      organizationId: null,
      businessUnitId: null,
      requestedSlug: "connectpood",
    });

    expect(result).toMatchObject({ ok: false, reason: "STORE_NOT_CONFIGURED" });
  });

  it("rejects mismatched database organization/unit binding", async () => {
    const verifyBinding = vi.fn().mockResolvedValue(false);
    const result = await validatePublicStoreAccessForContext({
      surface: "STORE",
      boundSlug: "connect-pood",
      organizationId: "11111111-1111-4111-8111-111111111111",
      businessUnitId: "22222222-2222-4222-8222-222222222222",
      requestedSlug: "connect-pood",
      verifyBinding,
    });

    expect(result).toMatchObject({ ok: false, reason: "BINDING_INVALID" });
  });

  it("blocks store actions invoked from MH_PUBLIC or UNKNOWN hosts", async () => {
    const mhResult = await validatePublicStoreAccessForContext({
      surface: "MH_PUBLIC",
      boundSlug: "connect-pood",
      organizationId: null,
      businessUnitId: null,
      requestedSlug: "connect-pood",
    });
    expect(mhResult).toMatchObject({ ok: false, reason: "HOST_FORBIDDEN" });

    const unknownResult = await validatePublicStoreAccessForContext({
      surface: "UNKNOWN",
      boundSlug: "connect-pood",
      organizationId: null,
      businessUnitId: null,
      requestedSlug: "connect-pood",
    });
    expect(unknownResult).toMatchObject({ ok: false, reason: "HOST_FORBIDDEN" });
  });
});

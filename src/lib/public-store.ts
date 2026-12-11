import "server-only";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import {
  classifyHost,
  getDomainConfig,
  normalizeSlugValue,
  resolveRequestHost,
  type HostSurface,
} from "@/lib/domains";

export type BoundStoreRequestContext = {
  surface: HostSurface;
  isStoreDomain: boolean;
  boundSlug: string | null;
  organizationId: string | null;
  businessUnitId: string | null;
};

export type PublicStoreAccessResult =
  | { ok: true; slug: string }
  | { ok: false; reason: "HOST_FORBIDDEN" | "STORE_NOT_CONFIGURED" | "CATALOG_MISMATCH" | "BINDING_INVALID"; error: string };

export async function validatePublicStoreAccessForContext(options: {
  surface: HostSurface;
  boundSlug: string | null;
  organizationId: string | null;
  businessUnitId: string | null;
  requestedSlug: string;
  verifyBinding?: (params: {
    slug: string;
    organizationId: string | null;
    businessUnitId: string | null;
  }) => Promise<boolean>;
}): Promise<PublicStoreAccessResult> {
  if (options.surface === "MH_PUBLIC" || options.surface === "UNKNOWN") {
    return {
      ok: false,
      reason: "HOST_FORBIDDEN",
      error: "Acesso à loja não permitido neste domínio.",
    };
  }

  const normalizedRequested = normalizeSlugValue(options.requestedSlug);
  if (!normalizedRequested) {
    return {
      ok: false,
      reason: "CATALOG_MISMATCH",
      error: "Catálogo inválido.",
    };
  }

  if (options.surface === "STORE") {
    if (!options.boundSlug) {
      return {
        ok: false,
        reason: "STORE_NOT_CONFIGURED",
        error: "Vitrine não configurada para este domínio.",
      };
    }

    if (normalizedRequested !== options.boundSlug) {
      return {
        ok: false,
        reason: "CATALOG_MISMATCH",
        error: "Catálogo não permitido neste domínio.",
      };
    }

    if ((options.organizationId || options.businessUnitId) && options.verifyBinding) {
      const valid = await options.verifyBinding({
        slug: options.boundSlug,
        organizationId: options.organizationId,
        businessUnitId: options.businessUnitId,
      });
      if (!valid) {
        return {
          ok: false,
          reason: "BINDING_INVALID",
          error: "Vínculo da loja inválido para este domínio.",
        };
      }
    }
  }

  return { ok: true, slug: normalizedRequested };
}

export async function resolveBoundStoreForRequest(): Promise<BoundStoreRequestContext> {
  const requestHeaders = await headers();
  const config = getDomainConfig();
  const host = resolveRequestHost(requestHeaders, undefined, config);
  const classification = classifyHost(host, config);

  return {
    surface: classification.kind,
    isStoreDomain: classification.kind === "STORE",
    boundSlug: config.storeCatalogSlug,
    organizationId: config.storeOrganizationId,
    businessUnitId: config.storeBusinessUnitId,
  };
}

export async function assertPublicStoreAccess(requestedSlug: string): Promise<PublicStoreAccessResult> {
  const context = await resolveBoundStoreForRequest();
  return validatePublicStoreAccessForContext({
    surface: context.surface,
    boundSlug: context.boundSlug,
    organizationId: context.organizationId,
    businessUnitId: context.businessUnitId,
    requestedSlug,
    verifyBinding: async ({ slug, organizationId, businessUnitId }) => {
      const supabase = await createClient();
      const { data, error } = await supabase.rpc("verify_public_store_binding", {
        p_slug: slug,
        p_organization_id: organizationId ?? undefined,
        p_business_unit_id: businessUnitId ?? undefined,
      });
      return !error && data === true;
    },
  });
}

export async function assertPanelActionAllowed(): Promise<{ ok: true } | { ok: false; error: string }> {
  const requestHeaders = await headers();
  const config = getDomainConfig();
  const host = resolveRequestHost(requestHeaders, undefined, config);
  const classification = classifyHost(host, config);
  if (classification.kind === "APP" || classification.kind === "DELIVERY_APP" || classification.kind === "LEGACY_LOCAL") {
    return { ok: true };
  }
  return { ok: false, error: "Operação disponível somente no painel administrativo." };
}

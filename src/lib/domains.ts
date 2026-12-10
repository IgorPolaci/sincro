const LOCAL_HOSTNAMES = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const SLUG_REGEX = /^[a-z0-9][a-z0-9-]{1,120}$/;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type HostSurface =
  | "WWW_REDIRECT"
  | "STORE"
  | "MH_PUBLIC"
  | "APP"
  | "DELIVERY_APP"
  | "LEGACY_LOCAL"
  | "UNKNOWN";

export type HostClassification =
  | { kind: "WWW_REDIRECT"; host: string; targetOrigin: string; canonicalHost: string; brand: "STORE" | "MH_PUBLIC" }
  | { kind: "STORE"; host: string }
  | { kind: "MH_PUBLIC"; host: string }
  | { kind: "APP"; host: string }
  | { kind: "DELIVERY_APP"; host: string }
  | { kind: "LEGACY_LOCAL"; host: string }
  | { kind: "UNKNOWN"; host: string };

export type DomainConfig = {
  appOrigin: string | null;
  appHost: string | null;
  deliveryAppOrigin: string | null;
  deliveryAppHost: string | null;
  mhOrigin: string | null;
  mhHost: string | null;
  storeOrigin: string | null;
  storeHost: string | null;
  storeCatalogSlug: string | null;
  storeOrganizationId: string | null;
  storeBusinessUnitId: string | null;
  legacyAllowedHosts: string[];
  trustedProxyHosts: string[];
};

export type RoutePolicyDecision =
  | { action: "allow"; requireAuth: boolean }
  | { action: "rewrite"; pathname: string }
  | { action: "redirect"; status: 307 | 308; destination: string }
  | { action: "not_found" };

export function parseOriginUrl(rawValue: string | null | undefined): { origin: string; hostname: string } | null {
  const trimmed = rawValue?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return {
      origin: parsed.origin.replace(/\/+$/, ""),
      hostname: parsed.hostname.toLowerCase(),
    };
  } catch {
    return null;
  }
}

export function normalizeSlugValue(rawValue: string | null | undefined): string | null {
  const normalized = rawValue?.trim().toLowerCase();
  if (!normalized || !SLUG_REGEX.test(normalized)) return null;
  return normalized;
}

export function normalizeUuidValue(rawValue: string | null | undefined): string | null {
  const normalized = rawValue?.trim().toLowerCase();
  if (!normalized || !UUID_REGEX.test(normalized)) return null;
  return normalized;
}

export function parseHostList(rawValue: string | null | undefined): string[] {
  if (!rawValue) return [];
  return rawValue
    .split(",")
    .map((entry) => extractHostname(entry))
    .filter((entry): entry is string => Boolean(entry));
}

export function extractHostname(rawHost: string | null | undefined): string | null {
  const first = rawHost?.split(",")[0]?.trim().toLowerCase();
  if (!first) return null;

  if (first.startsWith("[")) {
    const closingBracket = first.indexOf("]");
    if (closingBracket === -1) return null;
    return first.slice(0, closingBracket + 1);
  }

  const colonCount = (first.match(/:/g) ?? []).length;
  if (colonCount === 1) {
    return first.split(":")[0] || null;
  }

  return first;
}

export function getDomainConfig(): DomainConfig {
  const appParsed = parseOriginUrl(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL);
  const deliveryAppParsed = parseOriginUrl(
    process.env.DELIVERY_APP_URL || process.env.NEXT_PUBLIC_DELIVERY_APP_URL,
  );
  const mhParsed = parseOriginUrl(
    process.env.MH_PUBLIC_URL || process.env.NEXT_PUBLIC_MH_SITE_URL || process.env.NEXT_PUBLIC_SITE_URL,
  );
  const storeParsed = parseOriginUrl(process.env.STORE_PUBLIC_URL || process.env.NEXT_PUBLIC_STORE_URL);

  const storeCatalogSlug = normalizeSlugValue(process.env.STORE_CATALOG_SLUG);
  const storeOrganizationId = normalizeUuidValue(process.env.STORE_ORGANIZATION_ID);
  const storeBusinessUnitId = normalizeUuidValue(process.env.STORE_BUSINESS_UNIT_ID);

  const legacyAllowedHosts = parseHostList(process.env.ALLOWED_LEGACY_HOSTS);
  const trustedProxyHosts = parseHostList(process.env.VINEXT_TRUSTED_HOSTS);

  return {
    appOrigin: appParsed?.origin ?? null,
    appHost: appParsed?.hostname ?? null,
    deliveryAppOrigin: deliveryAppParsed?.origin ?? null,
    deliveryAppHost: deliveryAppParsed?.hostname ?? null,
    mhOrigin: mhParsed?.origin ?? null,
    mhHost: mhParsed?.hostname ?? null,
    storeOrigin: storeParsed?.origin ?? null,
    storeHost: storeParsed?.hostname ?? null,
    storeCatalogSlug,
    storeOrganizationId,
    storeBusinessUnitId,
    legacyAllowedHosts,
    trustedProxyHosts,
  };
}

function hostMatchesPattern(hostname: string, pattern: string): boolean {
  if (hostname === pattern) return true;
  if (pattern.startsWith("*.")) {
    const suffix = pattern.slice(1);
    return hostname.length > suffix.length && hostname.endsWith(suffix);
  }
  return false;
}

function isKnownConfigHost(hostname: string, config: DomainConfig): boolean {
  if (LOCAL_HOSTNAMES.has(hostname)) return true;
  if (config.appHost && hostname === config.appHost) return true;
  if (config.deliveryAppHost && hostname === config.deliveryAppHost) return true;
  if (config.mhHost && (hostname === config.mhHost || hostname === `www.${config.mhHost}`)) return true;
  if (config.storeHost && (hostname === config.storeHost || hostname === `www.${config.storeHost}`)) return true;
  return config.legacyAllowedHosts.some((pattern) => hostMatchesPattern(hostname, pattern));
}

export function resolveRequestHost(headers: Pick<Headers, "get">, fallbackUrl?: string, config = getDomainConfig()): string {
  const forwardedRaw = headers.get("x-forwarded-host");
  const forwardedHost = extractHostname(forwardedRaw);
  const directHostRaw = headers.get("host");
  const directHost = extractHostname(directHostRaw);

  if (forwardedHost && directHost && forwardedHost !== directHost) {
    const trustedExplicit = config.trustedProxyHosts.some((p) => hostMatchesPattern(forwardedHost, p));
    if (trustedExplicit || isKnownConfigHost(forwardedHost, config)) {
      return forwardedHost;
    }
  }

  if (directHost) return directHost;

  if (fallbackUrl) {
    try {
      return new URL(fallbackUrl).hostname.toLowerCase();
    } catch {
      return "";
    }
  }

  return "";
}

function buildHttpsApexOrigin(canonicalHost: string, configuredOrigin: string | null): string {
  if (configuredOrigin) {
    try {
      const parsed = new URL(configuredOrigin);
      parsed.protocol = "https:";
      parsed.hostname = canonicalHost;
      parsed.port = "";
      return parsed.origin.replace(/\/+$/, "");
    } catch {
      // Fallback below
    }
  }
  return `https://${canonicalHost}`;
}

export function classifyHost(rawHost: string | null | undefined, config = getDomainConfig()): HostClassification {
  const host = extractHostname(rawHost) ?? "";
  if (!host) {
    const hasDedicatedDomains = Boolean(config.storeHost || config.mhHost);
    return hasDedicatedDomains ? { kind: "UNKNOWN", host: "" } : { kind: "LEGACY_LOCAL", host: "" };
  }

  if (LOCAL_HOSTNAMES.has(host)) {
    return { kind: "LEGACY_LOCAL", host };
  }

  if (config.storeHost) {
    if (host === config.storeHost) {
      return { kind: "STORE", host };
    }
    if (!config.storeHost.startsWith("www.") && host === `www.${config.storeHost}`) {
      return {
        kind: "WWW_REDIRECT",
        host,
        canonicalHost: config.storeHost,
        targetOrigin: buildHttpsApexOrigin(config.storeHost, config.storeOrigin),
        brand: "STORE",
      };
    }
  }

  if (config.mhHost) {
    if (host === config.mhHost) {
      return { kind: "MH_PUBLIC", host };
    }
    if (!config.mhHost.startsWith("www.") && host === `www.${config.mhHost}`) {
      return {
        kind: "WWW_REDIRECT",
        host,
        canonicalHost: config.mhHost,
        targetOrigin: buildHttpsApexOrigin(config.mhHost, config.mhOrigin),
        brand: "MH_PUBLIC",
      };
    }
  }

  if (config.appHost && host === config.appHost) {
    return { kind: "APP", host };
  }

  if (config.deliveryAppHost && host === config.deliveryAppHost) {
    return { kind: "DELIVERY_APP", host };
  }

  if (config.legacyAllowedHosts.some((pattern) => hostMatchesPattern(host, pattern))) {
    return { kind: "LEGACY_LOCAL", host };
  }

  const hasPublicSurfaces = Boolean(config.storeHost || config.mhHost);
  if (!hasPublicSurfaces) {
    return { kind: "LEGACY_LOCAL", host };
  }

  return { kind: "UNKNOWN", host };
}

export function isBypassAssetPath(pathname: string): boolean {
  return (
    pathname.startsWith("/_next/static/") ||
    pathname.startsWith("/_next/image") ||
    pathname.startsWith("/brand/") ||
    pathname === "/favicon.ico" ||
    /\.(?:svg|png|jpg|jpeg|gif|webp|ico|css|js|map|txt|woff2?)$/i.test(pathname)
  );
}

export function isGuestOnlyAuthPath(pathname: string): boolean {
  return pathname === "/login" || pathname.startsWith("/login/") || pathname === "/recuperar-senha" || pathname.startsWith("/recuperar-senha/");
}

export function isRecoveryOrCallbackPath(pathname: string): boolean {
  return (
    pathname === "/redefinir-senha" ||
    pathname.startsWith("/redefinir-senha/") ||
    pathname === "/auth/confirm" ||
    pathname.startsWith("/auth/confirm/") ||
    pathname === "/auth/unit-switch"
  );
}

export function isAppPublicPath(pathname: string): boolean {
  return (
    isGuestOnlyAuthPath(pathname) ||
    isRecoveryOrCallbackPath(pathname) ||
    pathname.startsWith("/loja/") ||
    pathname.startsWith("/pedido/") ||
    pathname === "/acompanhar" ||
    pathname.startsWith("/acompanhar/") ||
    pathname === "/api/health"
  );
}

export function isDeliveryPath(pathname: string): boolean {
  const cleanPath = normalizePathWithoutTrailingSlash(pathname || "/");
  return [
    "/ecommerce",
    "/pedidos",
    "/vendas",
    "/produtos",
    "/estoque",
    "/delivery",
    "/financeiro",
  ].some((prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`));
}

function isCentralPanelPath(pathname: string): boolean {
  const cleanPath = normalizePathWithoutTrailingSlash(pathname || "/");
  return (
    cleanPath === "/login" ||
    cleanPath.startsWith("/login/") ||
    cleanPath === "/recuperar-senha" ||
    cleanPath.startsWith("/recuperar-senha/") ||
    cleanPath === "/redefinir-senha" ||
    cleanPath.startsWith("/redefinir-senha/") ||
    cleanPath === "/auth/confirm" ||
    cleanPath.startsWith("/auth/confirm/") ||
    cleanPath === "/selecionar-negocio" ||
    cleanPath.startsWith("/selecionar-negocio/") ||
    cleanPath === "/admin" ||
    cleanPath.startsWith("/admin/")
  );
}

function isValidTrackingRouteSegment(rawSegment: string): boolean {
  if (!rawSegment || rawSegment.includes("/")) return false;
  let decoded = rawSegment;
  try {
    decoded = decodeURIComponent(rawSegment);
  } catch {
    decoded = rawSegment;
  }
  const trimmed = decoded.trim();
  if (!trimmed) return false;
  return /^([a-f0-9]{16,64})(?:$|[\s.,;:!?)—–-])/i.test(trimmed);
}

function normalizePathWithoutTrailingSlash(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

export function evaluateHostRoutePolicy(
  classification: HostClassification,
  pathname: string,
  search = "",
  config = getDomainConfig(),
  method = "GET",
): RoutePolicyDecision {
  const cleanSearch = search && !search.startsWith("?") ? `?${search}` : search;
  const cleanPath = normalizePathWithoutTrailingSlash(pathname || "/");
  const upperMethod = method.toUpperCase();
  const isReadMethod = upperMethod === "GET" || upperMethod === "HEAD";

  if (classification.kind === "UNKNOWN") {
    return { action: "not_found" };
  }

  if (classification.kind === "WWW_REDIRECT") {
    const targetPath = pathname || "/";
    const destination = `${classification.targetOrigin}${targetPath}${cleanSearch}`;
    if (extractHostname(new URL(destination).hostname) === classification.host) {
      return { action: "allow", requireAuth: false };
    }
    return { action: "redirect", status: 308, destination };
  }

  if (cleanPath === "/api/health") {
    return { action: "allow", requireAuth: false };
  }

  if (classification.kind === "STORE") {
    const boundSlug = config.storeCatalogSlug;
    if (!boundSlug) {
      return { action: "not_found" };
    }

    if (cleanPath === "/") {
      return { action: "rewrite", pathname: `/loja/${boundSlug}` };
    }

    if (cleanPath === `/loja/${boundSlug}`) {
      return isReadMethod
        ? { action: "redirect", status: 308, destination: `/${cleanSearch}` }
        : { action: "allow", requireAuth: false };
    }

    if (cleanPath.startsWith("/pedido/") && cleanPath.length > "/pedido/".length) {
      return { action: "allow", requireAuth: false };
    }

    return { action: "not_found" };
  }

  if (classification.kind === "MH_PUBLIC") {
    if (cleanPath === "/") {
      return { action: "rewrite", pathname: "/acompanhar" };
    }

    if (cleanPath === "/acompanhar") {
      return { action: "allow", requireAuth: false };
    }

    if (cleanPath.startsWith("/acompanhar/")) {
      const rest = cleanPath.slice("/acompanhar/".length);
      return isValidTrackingRouteSegment(rest)
        ? { action: "allow", requireAuth: false }
        : { action: "not_found" };
    }

    return { action: "not_found" };
  }

  if (classification.kind === "APP" || classification.kind === "DELIVERY_APP") {
    if (classification.kind === "APP" && config.deliveryAppOrigin && isDeliveryPath(cleanPath)) {
      return {
        action: "redirect",
        status: 308,
        destination: `${config.deliveryAppOrigin}${cleanPath}${cleanSearch}`,
      };
    }

    if (classification.kind === "DELIVERY_APP" && config.appOrigin && isCentralPanelPath(cleanPath)) {
      return {
        action: "redirect",
        status: 308,
        destination: `${config.appOrigin}${cleanPath}${cleanSearch}`,
      };
    }

    if (
      config.mhOrigin &&
      config.mhHost &&
      config.mhHost !== classification.host &&
      (cleanPath === "/acompanhar" || cleanPath.startsWith("/acompanhar/"))
    ) {
      const targetPath = cleanPath === "/acompanhar" ? "/" : pathname;
      return { action: "redirect", status: 308, destination: `${config.mhOrigin}${targetPath}${cleanSearch}` };
    }

    if (
      config.storeOrigin &&
      config.storeHost &&
      config.storeHost !== classification.host &&
      config.storeCatalogSlug &&
      cleanPath === `/loja/${config.storeCatalogSlug}`
    ) {
      return { action: "redirect", status: 308, destination: `${config.storeOrigin}/${cleanSearch}` };
    }

    if (
      config.storeOrigin &&
      config.storeHost &&
      config.storeHost !== classification.host &&
      cleanPath.startsWith("/pedido/")
    ) {
      return { action: "redirect", status: 308, destination: `${config.storeOrigin}${pathname}${cleanSearch}` };
    }

    return { action: "allow", requireAuth: !isAppPublicPath(cleanPath) };
  }

  // LEGACY_LOCAL (localhost, 127.0.0.1, allowed workers.dev transition hosts)
  return { action: "allow", requireAuth: !isAppPublicPath(cleanPath) };
}

export function sanitizeInternalRedirectPath(rawNext: string | null | undefined, fallback = "/redefinir-senha"): string {
  const candidate = rawNext?.trim();
  if (!candidate) return fallback;
  if (!candidate.startsWith("/")) return fallback;
  if (candidate.startsWith("//") || candidate.startsWith("/\\")) return fallback;
  if (candidate.includes("\\") || /[\u0000-\u001f\u007f]/.test(candidate)) return fallback;
  try {
    const parsed = new URL(candidate, "https://panel.invalid");
    if (parsed.origin !== "https://panel.invalid") return fallback;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}

export function getPublicMhOrigin(): string {
  const parsed = parseOriginUrl(
    process.env.NEXT_PUBLIC_MH_SITE_URL || process.env.MH_PUBLIC_URL || process.env.NEXT_PUBLIC_SITE_URL,
  );
  return parsed?.origin ?? "";
}

export function getPublicStoreOrigin(): string {
  const parsed = parseOriginUrl(process.env.STORE_PUBLIC_URL || process.env.NEXT_PUBLIC_STORE_URL);
  return parsed?.origin ?? "";
}

export function getDeliveryAppOrigin(): string {
  const parsed = parseOriginUrl(
    process.env.DELIVERY_APP_URL || process.env.NEXT_PUBLIC_DELIVERY_APP_URL,
  );
  return parsed?.origin ?? "";
}

export function getCentralAppOrigin(): string {
  const parsed = parseOriginUrl(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL);
  return parsed?.origin ?? "";
}

export function getAdministrativeAppUrl(
  unitType: "TECHNICAL_ASSISTANCE" | "STORE_DELIVERY",
  path = "/",
): string {
  const origin = unitType === "STORE_DELIVERY" ? getDeliveryAppOrigin() : getCentralAppOrigin();
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return origin ? `${origin}${cleanPath}` : cleanPath;
}

export function getPublicStoreUrl(slug: string | null | undefined, path = ""): string {
  const cleanSlug = normalizeSlugValue(slug);
  const storeOrigin = getPublicStoreOrigin();
  const configuredSlug = normalizeSlugValue(process.env.STORE_CATALOG_SLUG);
  const cleanPath = path ? (path.startsWith("/") ? path : `/${path}`) : "";

  if (storeOrigin && (!configuredSlug || !cleanSlug || configuredSlug === cleanSlug)) {
    return `${storeOrigin}${cleanPath || "/"}`;
  }

  if (cleanSlug) {
    return cleanPath ? `/loja/${cleanSlug}${cleanPath}` : `/loja/${cleanSlug}`;
  }

  return cleanPath || "/";
}

export function getPublicOrderUrl(code: string | null | undefined): string {
  const cleanCode = code?.trim();
  if (!cleanCode) return "/";
  const path = `/pedido/${encodeURIComponent(cleanCode)}`;
  const storeOrigin = getPublicStoreOrigin();
  return storeOrigin ? `${storeOrigin}${path}` : path;
}

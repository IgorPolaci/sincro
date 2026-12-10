import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  classifyHost,
  evaluateHostRoutePolicy,
  getDomainConfig,
  isGuestOnlyAuthPath,
  resolveRequestHost,
  type DomainConfig,
  type HostClassification,
} from "@/lib/domains";

function resolveRedirectOrigin(
  request: NextRequest,
  classification: HostClassification,
  config: DomainConfig,
): string {
  if (classification.kind === "WWW_REDIRECT") {
    return classification.targetOrigin;
  }
  if (classification.kind === "APP" && config.appOrigin) {
    return config.appOrigin;
  }
  if (classification.kind === "DELIVERY_APP" && config.deliveryAppOrigin) {
    return config.deliveryAppOrigin;
  }
  if (classification.kind === "STORE" && config.storeOrigin) {
    return config.storeOrigin;
  }
  if (classification.kind === "MH_PUBLIC" && config.mhOrigin) {
    return config.mhOrigin;
  }

  const resolvedHost = resolveRequestHost(request.headers, request.url, config);
  const reqUrl = new URL(request.url);
  if (resolvedHost) {
    const port = reqUrl.port ? `:${reqUrl.port}` : "";
    const proto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || reqUrl.protocol.replace(":", "");
    const safeProto = proto === "https" || proto === "http" ? proto : "http";
    return `${safeProto}://${resolvedHost}${port}`;
  }
  return reqUrl.origin;
}

function buildAbsoluteRedirectUrl(
  destination: string,
  request: NextRequest,
  classification: HostClassification,
  config: DomainConfig,
): URL {
  if (/^https?:\/\//i.test(destination)) {
    return new URL(destination);
  }
  const baseOrigin = resolveRedirectOrigin(request, classification, config);
  return new URL(destination, baseOrigin);
}

export async function updateSession(request: NextRequest) {
  const config = getDomainConfig();
  const host = resolveRequestHost(request.headers, request.url, config);
  const classification = classifyHost(host, config);
  const decision = evaluateHostRoutePolicy(
    classification,
    request.nextUrl.pathname,
    request.nextUrl.search,
    config,
    request.method,
  );

  if (decision.action === "not_found") {
    return new NextResponse("Not Found", {
      status: 404,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        Vary: "Host",
        "Cache-Control": "no-store",
      },
    });
  }

  if (decision.action === "redirect") {
    const targetUrl = buildAbsoluteRedirectUrl(decision.destination, request, classification, config);
    const redirectResponse = NextResponse.redirect(targetUrl, decision.status);
    redirectResponse.headers.set("Vary", "Host");
    redirectResponse.headers.set("Cache-Control", "no-store");
    return redirectResponse;
  }

  if (decision.action === "rewrite") {
    const rewriteUrl = request.nextUrl.clone();
    rewriteUrl.pathname = decision.pathname;
    const rewriteResponse = NextResponse.rewrite(rewriteUrl);
    rewriteResponse.headers.set("Vary", "Host");
    return rewriteResponse;
  }

  // Public surfaces (connectpood.com.br storefront & mhcelulares.com.br tracking) never require panel auth.
  if (classification.kind === "STORE" || classification.kind === "MH_PUBLIC") {
    const publicResponse = NextResponse.next({ request });
    publicResponse.headers.set("Vary", "Host");
    return publicResponse;
  }

  let response = NextResponse.next({ request });
  response.headers.set("Vary", "Host");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (values) => {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        response.headers.set("Vary", "Host");
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user && decision.requireAuth) {
    const loginUrl = buildAbsoluteRedirectUrl("/login", request, classification, config);
    const loginRedirect = NextResponse.redirect(loginUrl);
    loginRedirect.headers.set("Vary", "Host");
    return loginRedirect;
  }

  if (user && isGuestOnlyAuthPath(request.nextUrl.pathname)) {
    const homeUrl = buildAbsoluteRedirectUrl("/", request, classification, config);
    const homeRedirect = NextResponse.redirect(homeUrl);
    homeRedirect.headers.set("Vary", "Host");
    return homeRedirect;
  }

  return response;
}

import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  classifyHost,
  getDomainConfig,
  resolveRequestHost,
  sanitizeInternalRedirectPath,
} from "@/lib/domains";

const otpTypeSchema = z.enum(["recovery", "invite", "magiclink", "email_change", "signup", "email"]);

function resolveCallbackOrigin(request: NextRequest): string {
  const config = getDomainConfig();
  const host = resolveRequestHost(request.headers, request.url, config);
  const classification = classifyHost(host, config);
  if (classification.kind === "APP" && config.appOrigin) {
    return config.appOrigin;
  }
  const reqUrl = new URL(request.url);
  return host ? `${reqUrl.protocol}//${host}${reqUrl.port ? `:${reqUrl.port}` : ""}` : reqUrl.origin;
}

export async function GET(request: NextRequest) {
  const config = getDomainConfig();
  const host = resolveRequestHost(request.headers, request.url, config);
  const classification = classifyHost(host, config);
  if (classification.kind !== "APP" && classification.kind !== "LEGACY_LOCAL") {
    return new NextResponse("Not Found", { status: 404, headers: { Vary: "Host", "Cache-Control": "no-store" } });
  }

  const url = new URL(request.url);
  const origin = resolveCallbackOrigin(request);
  const next = sanitizeInternalRedirectPath(url.searchParams.get("next"), "/redefinir-senha");
  const code = url.searchParams.get("code")?.trim();
  const tokenHash = url.searchParams.get("token_hash")?.trim();
  const parsedType = otpTypeSchema.safeParse(url.searchParams.get("type"));

  const supabase = await createClient();
  const result = code
    ? await supabase.auth.exchangeCodeForSession(code)
    : tokenHash && parsedType.success
      ? await supabase.auth.verifyOtp({ token_hash: tokenHash, type: parsedType.data })
      : { error: new Error("Link inválido") };

  if (result.error) {
    return NextResponse.redirect(new URL("/recuperar-senha?erro=link", origin));
  }

  return NextResponse.redirect(new URL(next, origin));
}

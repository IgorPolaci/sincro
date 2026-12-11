import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";
import { decryptPayload, getBrowserBinding, sha256Hex } from "@/lib/business-unit-handoff";

const querySchema = z.object({ code: z.string().min(32).max(128) });

export async function GET(request: NextRequest) {
  const config = getDomainConfig();
  const host = resolveRequestHost(request.headers, request.url, config);
  const classification = classifyHost(host, config);
  const destination =
    classification.kind === "DELIVERY_APP"
      ? "DELIVERY"
      : classification.kind === "APP"
        ? "ASSISTANCE"
        : null;
  if (!destination) {
    return new NextResponse("Not Found", { status: 404, headers: { Vary: "Host", "Cache-Control": "no-store" } });
  }

  const parsed = querySchema.safeParse({ code: new URL(request.url).searchParams.get("code") });
  if (!parsed.success) {
    return new NextResponse("Handoff inválido", { status: 400, headers: { "Cache-Control": "no-store" } });
  }

  const codeHash = await sha256Hex(parsed.data.code);
  const browserBinding = await getBrowserBinding(destination);
  const supabase = await createClient();
  const { data: encryptedPayload, error } = await supabase.rpc("consume_business_unit_handoff", {
    p_code_hash: codeHash,
    p_destination: destination,
    p_browser_binding: browserBinding,
  });
  if (error || typeof encryptedPayload !== "string") {
    return new NextResponse("Handoff expirado ou já utilizado", {
      status: 410,
      headers: { "Cache-Control": "no-store" },
    });
  }

  let payload: Awaited<ReturnType<typeof decryptPayload>>;
  try {
    payload = await decryptPayload(encryptedPayload);
  } catch (error) {
    if (error instanceof Error && error.message === "HANDOFF_KEY_MISMATCH") {
      return new NextResponse("Chaves de criptografia diferentes entre origem e destino", {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      });
    }
    if (error instanceof z.ZodError) {
      console.error("Business unit handoff payload validation failed", {
        fields: error.issues.map((issue) => issue.path.join(".")),
      });
      return new NextResponse("Dados da sessão inválidos para a troca de ambiente", {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      });
    }
    console.error("Business unit handoff decryption failed", {
      category: error instanceof Error ? error.name : "unknown",
    });
    return new NextResponse("Não foi possível validar a troca de ambiente (cifra)", {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  if (payload.destination !== destination) {
    return new NextResponse("Destino da troca de ambiente inválido", {
      status: 400,
      headers: { "Cache-Control": "no-store" },
    });
  }

  try {
    const { error: sessionError } = await supabase.auth.setSession({
      access_token: payload.accessToken,
      refresh_token: payload.refreshToken,
    });
    if (sessionError) {
      console.error("Business unit handoff session failed", { category: sessionError.name, status: sessionError.status });
      return new NextResponse("Não foi possível ativar a sessão no novo domínio", {
        status: 400,
        headers: { "Cache-Control": "no-store" },
      });
    }

    const cookieStore = await cookies();
    cookieStore.set("sincro_business_unit", payload.businessUnitId, {
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return NextResponse.redirect(new URL("/dashboard", request.url), 303);
  } catch (error) {
    console.error("Business unit handoff cookie failed", {
      category: error instanceof Error ? error.name : "unknown",
    });
    return new NextResponse("Não foi possível concluir a troca de ambiente", {
      status: 500,
      headers: { "Cache-Control": "no-store" },
    });
  }
}

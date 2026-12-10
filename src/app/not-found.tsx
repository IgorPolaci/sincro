import Link from "next/link";
import { headers } from "next/headers";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";

export default async function NotFound() {
  let homeHref = "/dashboard";
  let homeLabel = "Ir ao painel";

  try {
    const requestHeaders = await headers();
    const config = getDomainConfig();
    const host = resolveRequestHost(requestHeaders, undefined, config);
    const classification = classifyHost(host, config);
    if (classification.kind === "STORE" || classification.kind === "MH_PUBLIC" || classification.kind === "UNKNOWN") {
      homeHref = "/";
      homeLabel = "Voltar ao início";
    }
  } catch {
    // Fallback during static generation when headers() is unavailable
  }

  return (
    <main className="grid min-h-screen place-items-center p-6 text-center">
      <section>
        <p className="text-primary text-sm font-semibold">404</p>
        <h1 className="mt-2 text-2xl font-bold">Página não encontrada</h1>
        <p className="text-muted mt-2 text-sm">Verifique o endereço ou volte para uma área conhecida.</p>
        <Link className="bg-primary mt-5 inline-flex rounded-lg px-4 py-2 text-sm font-semibold text-white" href={homeHref}>
          {homeLabel}
        </Link>
      </section>
    </main>
  );
}

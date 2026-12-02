"use client";

import { ArrowLeft } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/utils";

const knownParents = new Set([
  "/ordens-de-servico",
  "/clientes",
  "/produtos",
  "/vendas",
  "/orcamentos",
  "/estoque",
  "/ecommerce",
  "/ecommerce/produtos",
  "/configuracoes",
]);

function resolveFallbackHref(pathname: string | null) {
  if (!pathname || pathname === "/dashboard") return "/selecionar-negocio";
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length <= 1) return "/dashboard";
  const parent = `/${segments.slice(0, -1).join("/")}`;
  return knownParents.has(parent) ? parent : "/dashboard";
}

export function BackButton({
  fallbackHref,
  tone = "dark",
  className,
}: {
  fallbackHref?: string;
  tone?: "dark" | "light";
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const targetFallback = fallbackHref ?? resolveFallbackHref(pathname);

  function handleBack() {
    if (typeof window !== "undefined" && window.history.length > 1) {
      router.back();
      return;
    }
    router.push(targetFallback);
  }

  return (
    <button
      type="button"
      onClick={handleBack}
      aria-label="Voltar para a tela anterior"
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition",
        tone === "dark"
          ? "border-white/10 bg-[#111622] text-slate-200 hover:border-white/20 hover:bg-white/5 hover:text-white"
          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900",
        className,
      )}
    >
      <ArrowLeft className="h-3.5 w-3.5" />
      Voltar
    </button>
  );
}

export function DashboardBackBar() {
  const pathname = usePathname();
  if (pathname?.endsWith("/imprimir")) return null;
  return (
    <div className="-mb-2 print:hidden">
      <BackButton tone="dark" />
    </div>
  );
}

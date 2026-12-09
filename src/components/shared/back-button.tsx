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
  preferFallback = false,
  tone = "dark",
  iconOnly = false,
  className,
}: {
  fallbackHref?: string;
  preferFallback?: boolean;
  tone?: "dark" | "light";
  iconOnly?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const targetFallback = fallbackHref ?? resolveFallbackHref(pathname);

  function handleBack() {
    if (!preferFallback && typeof window !== "undefined" && window.history.length > 1) {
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
      title="Voltar"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-lg border text-xs font-semibold transition print:hidden",
        iconOnly ? "h-9 w-9" : "h-9 gap-1.5 px-3",
        tone === "dark"
          ? "border-white/10 bg-[#111622] text-slate-300 hover:border-white/20 hover:bg-white/5 hover:text-white"
          : "border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900",
        className,
      )}
    >
      <ArrowLeft className="h-4 w-4" />
      {!iconOnly && <span>Voltar</span>}
    </button>
  );
}

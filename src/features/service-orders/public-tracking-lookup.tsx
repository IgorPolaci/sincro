"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, MessageCircle, Search, ShieldCheck, Wrench } from "lucide-react";
import { MhLogo } from "@/components/brand/mh-logo";
import { MH_BRAND } from "@/lib/brand";
import { extractTrackingTokenFromInput } from "@/lib/tracking";
import { buildWhatsAppUrl } from "@/lib/whatsapp";

export function PublicTrackingLookup() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const whatsappUrl = buildWhatsAppUrl(
    MH_BRAND.whatsapp,
    "Olá! Preciso de ajuda para acompanhar minha ordem de serviço.",
  );

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = extractTrackingTokenFromInput(value);
    if (!token) {
      setError(
        "Cole o link completo de acompanhamento enviado pela assistência ou informe o código da O.S.",
      );
      inputRef.current?.focus();
      return;
    }
    setError(null);
    router.push(`/acompanhar/${encodeURIComponent(token)}`);
  }

  return (
    <main
      className="dashboard-shell theme-mh flex min-h-screen flex-col justify-center px-4 py-10 sm:px-6"
      style={{
        backgroundImage:
          "radial-gradient(ellipse 70% 45% at 50% -5%, rgb(211 34 42 / 0.22), transparent 70%)",
      }}
    >
      <div className="mx-auto w-full max-w-xl space-y-6">
        <header className="flex flex-col items-center text-center">
          <MhLogo variant="mark" size={64} priority />
          <p className="text-primary mt-4 text-xs font-bold tracking-[0.2em] uppercase">
            {MH_BRAND.tagline}
          </p>
          <h1 className="text-foreground mt-2 text-2xl font-black tracking-tight sm:text-3xl">
            {MH_BRAND.name}
          </h1>
          <p className="text-muted mt-2 max-w-md text-sm leading-relaxed">
            Acompanhe em tempo real o diagnóstico, orçamento e andamento do seu atendimento técnico.
          </p>
        </header>

        <section className="border-border bg-card rounded-2xl border p-6 shadow-2xl shadow-black/30 sm:p-7">
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div>
              <label htmlFor="tracking-input" className="text-foreground block text-sm font-semibold">
                Link ou código de acompanhamento
              </label>
              <p className="text-muted mt-1 text-xs">
                Você recebeu este link ou código por WhatsApp ou no comprovante de entrada da sua O.S.
              </p>
              <div className="relative mt-3">
                <Search className="text-muted pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2" />
                <input
                  ref={inputRef}
                  id="tracking-input"
                  name="tracking"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={value}
                  onChange={(event) => {
                    setValue(event.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="https://mhcelulares.com.br/acompanhar/... ou código"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "tracking-input-error" : undefined}
                  className="border-border bg-surface text-foreground placeholder:text-muted/70 focus:border-primary h-11 w-full rounded-xl border pr-4 pl-10 text-sm transition outline-none"
                />
              </div>
              {error && (
                <p id="tracking-input-error" role="alert" className="mt-2 text-xs font-medium text-red-400">
                  {error}
                </p>
              )}
            </div>

            <button
              type="submit"
              className="bg-primary hover:bg-primary-dark inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold text-white shadow-lg transition-colors"
            >
              Acompanhar Ordem de Serviço
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <div className="border-border bg-card/70 rounded-xl border p-4">
            <div className="text-primary flex items-center gap-2 text-xs font-semibold uppercase">
              <Wrench className="h-4 w-4" />
              Status da bancada
            </div>
            <p className="text-muted mt-1.5 text-xs leading-relaxed">
              Consulte se o equipamento está em análise, aguardando peça ou pronto para retirada.
            </p>
          </div>
          <div className="border-border bg-card/70 rounded-xl border p-4">
            <div className="text-primary flex items-center gap-2 text-xs font-semibold uppercase">
              <ShieldCheck className="h-4 w-4" />
              Acesso privado
            </div>
            <p className="text-muted mt-1.5 text-xs leading-relaxed">
              A consulta funciona apenas com o link ou código exclusivo vinculado à sua ordem de serviço.
            </p>
          </div>
        </section>

        {whatsappUrl && (
          <div className="flex justify-center">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="border-border bg-card text-foreground hover:bg-surface-elevated inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition-colors"
            >
              <MessageCircle className="h-4 w-4 text-emerald-400" />
              Falar com a {MH_BRAND.name} no WhatsApp
            </a>
          </div>
        )}
      </div>
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  Clock,
  MessageCircle,
  Search,
  Smartphone,
  XCircle,
} from "lucide-react";
import { MhLogo } from "@/components/brand/mh-logo";
import { MH_BRAND } from "@/lib/brand";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";
import { rateLimit } from "@/lib/rate-limit";
import { createClient } from "@/lib/supabase/server";
import { extractTrackingToken, stepFromStatus } from "@/lib/tracking";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { FUNNEL_GROUPS } from "@/features/service-orders/dashboard-config";
import { SP_TIMEZONE } from "@/features/service-orders/dashboard-utils";

export const metadata: Metadata = {
  title: `Acompanhar O.S. · ${MH_BRAND.name}`,
  robots: { index: false, follow: false },
};

type PublicTimelineEntry = {
  status_name: string;
  status_code: string;
  changed_at: string;
};

type PublicServiceOrderPayload = {
  number: string;
  customer_first_name: string;
  equipment_name: string;
  model_name: string | null;
  status_code: string;
  status_name: string;
  step: string;
  estimated_delivery_at: string | null;
  pickup_scheduled_at: string | null;
  unit_name: string;
  timeline: PublicTimelineEntry[];
};

function formatDateTimeSP(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export default async function PublicTrackingPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const requestHeaders = await headers();
  const config = getDomainConfig();
  const host = resolveRequestHost(requestHeaders, undefined, config);
  const classification = classifyHost(host, config);
  if (classification.kind === "STORE" || classification.kind === "UNKNOWN") {
    notFound();
  }

  const { token } = await params;
  const cleanToken = extractTrackingToken(token);
  const lookupHref = classification.kind === "MH_PUBLIC" ? "/" : "/acompanhar";

  if (!cleanToken) {
    notFound();
  }

  if (token !== cleanToken) {
    redirect(`/acompanhar/${cleanToken}`);
  }

  const limit = await rateLimit("public_os_track", cleanToken, 30, 60);
  if (!limit.allowed) {
    return (
      <main className="dashboard-shell theme-mh flex min-h-screen items-center justify-center p-5">
        <div className="border-border bg-card w-full max-w-md space-y-3 rounded-2xl border p-8 text-center shadow-2xl">
          <MhLogo variant="mark" size={56} className="mx-auto" />
          <h1 className="text-foreground text-lg font-bold">Muitas consultas em seguida</h1>
          <p className="text-muted text-sm">
            Aguarde cerca de {limit.retryAfter} segundos e recarregue a página.
          </p>
        </div>
      </main>
    );
  }

  const supabase = await createClient();
  const { data } = await supabase.rpc("get_public_service_order", {
    p_token: cleanToken,
  });

  if (!data) {
    notFound();
  }

  const order = data as unknown as PublicServiceOrderPayload;
  const stepInfo = stepFromStatus(order.status_code);
  const estimatedFormatted = formatDateTimeSP(order.estimated_delivery_at);
  const pickupFormatted = formatDateTimeSP(order.pickup_scheduled_at);
  const storeWhatsappUrl = buildWhatsAppUrl(
    MH_BRAND.whatsapp,
    `Olá! Gostaria de falar sobre minha O.S. ${order.number}.`,
  );

  return (
    <main className="dashboard-shell theme-mh min-h-screen px-4 py-8 sm:px-6">
      <div className="mx-auto w-full max-w-xl space-y-5">
        {/* Cabeçalho com marca MH */}
        <header className="border-border bg-card flex items-center justify-between gap-4 rounded-2xl border p-5 shadow-xl shadow-black/30">
          <div className="flex min-w-0 items-center gap-3">
            <MhLogo variant="mark" size={44} priority />
            <div className="min-w-0">
              <p className="text-primary text-xs font-bold tracking-wider uppercase">
                {order.unit_name || MH_BRAND.name}
              </p>
              <h1 className="text-foreground truncate text-lg font-black tracking-tight sm:text-xl">
                Olá, {order.customer_first_name}!
              </h1>
            </div>
          </div>
          <span className="border-border bg-surface-elevated text-foreground shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold tabular-nums">
            {order.number}
          </span>
        </header>

        {/* Cartão do status atual */}
        <section className="border-border bg-card space-y-4 rounded-2xl border p-5 shadow-xl shadow-black/30 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <p className="text-muted flex items-center gap-1.5 text-xs font-medium">
                <Smartphone className="h-3.5 w-3.5" />
                <span>
                  {order.equipment_name}
                  {order.model_name ? ` · ${order.model_name}` : ""}
                </span>
              </p>
              <h2 className="text-foreground text-lg font-bold">
                {order.status_name}
              </h2>
            </div>

            {stepInfo.isCancelled ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-red-500/35 bg-red-500/15 px-3 py-1 text-xs font-semibold text-red-300">
                <XCircle className="h-3.5 w-3.5" />
                Cancelada
              </span>
            ) : (
              <span className="border-primary/40 bg-primary/15 text-primary inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold">
                <span className="bg-primary h-2 w-2 animate-pulse rounded-full motion-reduce:animate-none" />
                {stepInfo.label}
              </span>
            )}
          </div>

          <p className="border-border bg-surface text-foreground/90 rounded-xl border p-3.5 text-sm leading-relaxed">
            {stepInfo.customerMessage}
          </p>

          {(estimatedFormatted || pickupFormatted) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {estimatedFormatted && (
                <div className="border-border bg-surface-elevated/60 rounded-xl border p-3">
                  <p className="text-muted flex items-center gap-1.5 text-[11px] font-semibold uppercase">
                    <Clock className="h-3.5 w-3.5" />
                    Previsão de entrega
                  </p>
                  <p className="text-foreground mt-1 text-sm font-bold tabular-nums">
                    {estimatedFormatted}
                  </p>
                </div>
              )}

              {pickupFormatted && (
                <div className="border-cyan-500/30 bg-cyan-500/10 rounded-xl border p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300 uppercase">
                    <CalendarClock className="h-3.5 w-3.5" />
                    Retirada agendada
                  </p>
                  <p className="text-foreground mt-1 text-sm font-bold tabular-nums">
                    {pickupFormatted}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Linha do tempo vertical animada do funil */}
        {!stepInfo.isCancelled && (
          <section className="border-border bg-card rounded-2xl border p-5 shadow-xl shadow-black/30 sm:p-6">
            <h3 className="text-foreground mb-4 text-sm font-bold tracking-wide uppercase">
              Etapas do atendimento
            </h3>

            <ol className="space-y-4">
              {FUNNEL_GROUPS.map((stage, idx) => {
                const isDone = idx < stepInfo.stepIndex;
                const isCurrent = idx === stepInfo.stepIndex;

                return (
                  <li key={stage.id} className="relative flex items-start gap-3">
                    {idx < FUNNEL_GROUPS.length - 1 && (
                      <span
                        aria-hidden="true"
                        className={`absolute top-6 left-2.5 h-6 w-0.5 ${
                          isDone ? "bg-emerald-500/60" : "bg-border"
                        }`}
                      />
                    )}

                    <span
                      className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        isCurrent
                          ? "border-primary bg-primary/20 text-primary"
                          : isDone
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-400"
                            : "border-border bg-surface text-muted"
                      }`}
                    >
                      {isDone ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : isCurrent ? (
                        <span className="bg-primary h-2 w-2 animate-ping rounded-full motion-reduce:animate-none" />
                      ) : (
                        <span className="bg-muted/40 h-1.5 w-1.5 rounded-full" />
                      )}
                    </span>

                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-semibold ${
                          isCurrent
                            ? "text-primary"
                            : isDone
                              ? "text-foreground"
                              : "text-muted"
                        }`}
                      >
                        {stage.label}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
        )}

        {/* Histórico de atualizações (apenas nome do status e data) */}
        {order.timeline?.length > 0 && (
          <section className="border-border bg-card rounded-2xl border p-5 shadow-xl shadow-black/30 sm:p-6">
            <h3 className="text-foreground mb-3 text-sm font-bold tracking-wide uppercase">
              Atualizações
            </h3>
            <ul className="divide-border divide-y text-xs">
              {[...order.timeline].reverse().map((entry, idx) => (
                <li
                  key={`${entry.status_code}-${entry.changed_at}-${idx}`}
                  className="flex items-center justify-between gap-3 py-2.5"
                >
                  <span className="text-foreground font-medium">{entry.status_name}</span>
                  <time className="text-muted shrink-0 tabular-nums">
                    {formatDateTimeSP(entry.changed_at)}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-wrap items-center justify-center gap-3">
          {storeWhatsappUrl && (
            <a
              href={storeWhatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="bg-primary hover:bg-primary-dark inline-flex h-11 items-center gap-2 rounded-xl px-6 text-sm font-semibold text-white shadow-lg transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              Falar com a {MH_BRAND.name}
            </a>
          )}
          <Link
            href={lookupHref}
            className="border-border bg-card text-foreground hover:bg-surface-elevated inline-flex h-11 items-center gap-2 rounded-xl border px-5 text-sm font-semibold transition-colors"
          >
            <Search className="h-4 w-4" />
            Consultar outra O.S.
          </Link>
        </div>
      </div>
    </main>
  );
}

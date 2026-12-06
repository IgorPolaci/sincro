"use client";

import { useState } from "react";
import { Check, Copy, Link2, MessageCircle } from "lucide-react";
import { trackingUrl } from "@/lib/tracking";
import { buildWhatsAppUrl, contactPhone } from "@/lib/whatsapp";
import { MH_BRAND } from "@/lib/brand";

type PublicTrackingCardProps = {
  token: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
};

export function PublicTrackingCard({
  token,
  orderNumber,
  customerName,
  customerPhone,
  customerWhatsapp,
  equipmentName,
}: PublicTrackingCardProps) {
  const [copied, setCopied] = useState(false);

  const url = trackingUrl(token);
  const firstName = customerName.trim().split(/\s+/)[0];
  const phone = contactPhone({ whatsapp: customerWhatsapp, phone: customerPhone });
  const message = url
    ? `Olá${firstName ? `, ${firstName}` : ""}! Acompanhe em tempo real o andamento da sua O.S. ${orderNumber} (${equipmentName}).\n— ${MH_BRAND.name}\n\n${url}`
    : null;
  const whatsappUrl = message ? buildWhatsAppUrl(phone, message) : null;

  const handleCopy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failures
    }
  };

  if (!url) return null;

  return (
    <div className="border-border bg-card space-y-3 rounded-xl border p-5 shadow-sm">
      <div className="flex items-center gap-2">
        <Link2 className="text-primary h-4 w-4 shrink-0" />
        <h2 className="text-sm font-semibold">Acompanhamento do cliente</h2>
      </div>
      <p className="text-muted text-xs">
        Link público exclusivo desta O.S. (sem login, exibe apenas status e prazo).
      </p>
      <div className="flex flex-col gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? "Link copiado!" : "Copiar link"}</span>
        </button>

        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>Enviar acompanhamento por WhatsApp</span>
          </a>
        ) : (
          <button
            type="button"
            disabled
            title="Cliente sem telefone"
            className="border-border bg-surface text-muted inline-flex h-9 w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold opacity-50"
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span>Cliente sem telefone</span>
          </button>
        )}
      </div>
    </div>
  );
}

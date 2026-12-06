"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ClipboardCheck, MessageCircle } from "lucide-react";
import { trackingUrl } from "@/lib/tracking";
import { buildWhatsAppUrl, contactPhone } from "@/lib/whatsapp";
import { pickupReminder, type PickupReminderTone } from "@/lib/whatsapp-templates";
import { addServiceOrderNote } from "@/features/service-orders/actions";
import { STALE_PICKUP_NOTE_PREFIX } from "@/features/service-orders/dashboard-config";

type StalePickupActionsProps = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  daysWaiting: number;
  reminderTone: PickupReminderTone;
  canUpdate: boolean;
  publicToken?: string | null;
};

export function StalePickupActions({
  orderId,
  orderNumber,
  customerName,
  customerPhone,
  customerWhatsapp,
  equipmentName,
  daysWaiting,
  reminderTone,
  canUpdate,
  publicToken,
}: StalePickupActionsProps) {
  const router = useRouter();
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const phone = contactPhone({ whatsapp: customerWhatsapp, phone: customerPhone });
  const link = trackingUrl(publicToken);
  const message = pickupReminder({
    customerName,
    orderNumber,
    equipmentName,
    tone: reminderTone,
    daysWaiting,
    trackingUrl: link,
  });
  const whatsappUrl = buildWhatsAppUrl(phone, message);

  const handleRegisterContact = () => {
    setErrorMessage(null);
    setFeedback(null);
    startTransition(async () => {
      const result = await addServiceOrderNote({
        serviceOrderId: orderId,
        note: `${STALE_PICKUP_NOTE_PREFIX} enviada via WhatsApp`,
      });
      if (result.error) {
        setErrorMessage(result.error);
        return;
      }
      setFeedback("Registrado");
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {whatsappUrl ? (
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="Cobrar retirada via WhatsApp"
            className="border-border bg-surface-elevated text-emerald-400 hover:border-emerald-500/40 hover:bg-emerald-500/10 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors"
          >
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            <span>Cobrar</span>
          </a>
        ) : (
          <button
            type="button"
            disabled
            title="Cliente sem telefone"
            aria-label="Cliente sem telefone"
            className="border-border bg-surface text-muted inline-flex h-8 cursor-not-allowed items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold opacity-50"
          >
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            <span>Cobrar</span>
          </button>
        )}

        {canUpdate && (
          <button
            type="button"
            disabled={isPending}
            onClick={handleRegisterContact}
            title="Registrar cobrança de retirada na O.S."
            className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50"
          >
            {feedback ? (
              <Check className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            ) : (
              <ClipboardCheck className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{isPending ? "Salvando..." : feedback ?? "Registrar contato"}</span>
          </button>
        )}
      </div>

      {errorMessage && (
        <p className="text-right text-[11px] font-medium text-red-400">{errorMessage}</p>
      )}
    </div>
  );
}

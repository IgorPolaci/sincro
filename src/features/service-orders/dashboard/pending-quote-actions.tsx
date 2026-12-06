"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, MessageCircle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackingUrl } from "@/lib/tracking";
import { buildWhatsAppUrl, contactPhone } from "@/lib/whatsapp";
import { quoteReminder } from "@/lib/whatsapp-templates";
import { updateServiceOrderStatus } from "@/features/service-orders/actions";
import {
  CANCELLED_STATUS_CODE,
  QUOTE_APPROVED_STATUS_CODE,
  QUOTE_REJECTION_REASONS,
} from "@/features/service-orders/dashboard-config";

type PendingQuoteActionsProps = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  totalFormatted: string | null;
  canUpdate: boolean;
  canCancel: boolean;
  publicToken?: string | null;
};

export function PendingQuoteActions({
  orderId,
  orderNumber,
  customerName,
  customerPhone,
  customerWhatsapp,
  equipmentName,
  totalFormatted,
  canUpdate,
  canCancel,
  publicToken,
}: PendingQuoteActionsProps) {
  const router = useRouter();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [selectedReason, setSelectedReason] = useState<string>(QUOTE_REJECTION_REASONS[0]);
  const [customReason, setCustomReason] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const phone = contactPhone({ whatsapp: customerWhatsapp, phone: customerPhone });
  const link = trackingUrl(publicToken);
  const message = quoteReminder({
    customerName,
    orderNumber,
    equipmentName,
    totalFormatted,
    trackingUrl: link,
  });
  const whatsappUrl = buildWhatsAppUrl(phone, message);

  const handleApprove = () => {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await updateServiceOrderStatus({
        serviceOrderId: orderId,
        statusCode: QUOTE_APPROVED_STATUS_CODE,
        note: "Aprovado pelo cliente (contato direto)",
      });
      if (result.error) {
        setErrorMessage(result.error);
        return;
      }
      router.refresh();
    });
  };

  const handleRejectSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    const trimmedCustom = customReason.trim();
    const isOther = selectedReason === "Outro";
    if (isOther && trimmedCustom.length < 3) {
      setErrorMessage("Descreva o motivo da recusa.");
      return;
    }

    const reasonText = isOther
      ? trimmedCustom
      : trimmedCustom
        ? `${selectedReason} — ${trimmedCustom}`
        : selectedReason;

    if (!reasonText) {
      setErrorMessage("Informe o motivo da recusa.");
      return;
    }

    startTransition(async () => {
      const result = await updateServiceOrderStatus({
        serviceOrderId: orderId,
        statusCode: CANCELLED_STATUS_CODE,
        note: `Recusa: ${reasonText}`,
      });
      if (result.error) {
        setErrorMessage(result.error);
        return;
      }
      setRejectOpen(false);
      setCustomReason("");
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
            title="Cobrar aprovação via WhatsApp"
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
            onClick={handleApprove}
            className="border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5 shrink-0" />
            <span>Aprovado</span>
          </button>
        )}

        {canUpdate && canCancel && (
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              setErrorMessage(null);
              setRejectOpen(true);
            }}
            className="border-red-500/35 bg-red-500/10 text-red-300 hover:bg-red-500/20 inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-50"
          >
            <XCircle className="h-3.5 w-3.5 shrink-0" />
            <span>Recusado</span>
          </button>
        )}
      </div>

      {errorMessage && !rejectOpen && (
        <p className="text-right text-[11px] font-medium text-red-400">{errorMessage}</p>
      )}

      {rejectOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`reject-title-${orderId}`}
        >
          <form
            onSubmit={handleRejectSubmit}
            className="border-border bg-card text-foreground w-full max-w-md space-y-4 rounded-xl border p-6 shadow-xl"
          >
            <div>
              <h3 id={`reject-title-${orderId}`} className="text-base font-bold">
                Registrar recusa · {orderNumber}
              </h3>
              <p className="text-muted mt-1 text-xs">
                Selecione o motivo da recusa do orçamento. A O.S. será cancelada com este histórico.
              </p>
            </div>

            <label className="block space-y-1.5 text-xs font-semibold">
              <span>Motivo principal</span>
              <select
                value={selectedReason}
                onChange={(e) => setSelectedReason(e.target.value)}
                className="border-border bg-surface text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm outline-none"
              >
                {QUOTE_REJECTION_REASONS.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5 text-xs font-semibold">
              <span>
                {selectedReason === "Outro" ? "Descreva o motivo *" : "Observação (opcional)"}
              </span>
              <textarea
                rows={3}
                required={selectedReason === "Outro"}
                minLength={selectedReason === "Outro" ? 3 : undefined}
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                placeholder="Detalhes informados pelo cliente..."
                className="border-border bg-surface text-foreground focus:border-primary w-full rounded-lg border p-3 text-sm outline-none"
              />
            </label>

            {errorMessage && <p className="text-xs font-medium text-red-400">{errorMessage}</p>}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={isPending}
                onClick={() => {
                  setRejectOpen(false);
                  setErrorMessage(null);
                }}
              >
                Voltar
              </Button>
              <Button type="submit" variant="danger" disabled={isPending}>
                {isPending ? "Cancelando..." : "Confirmar recusa"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

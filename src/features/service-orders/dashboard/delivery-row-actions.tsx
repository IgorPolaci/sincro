"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, MessageCircle, PackageCheck, X } from "lucide-react";
import { trackingUrl } from "@/lib/tracking";
import { buildWhatsAppUrl, contactPhone } from "@/lib/whatsapp";
import { delayed, ready } from "@/lib/whatsapp-templates";
import { updateServiceOrderStatus } from "@/features/service-orders/actions";
import {
  CLOSED_DELIVERY_STATUS_CODE,
  isReadyStatus,
} from "@/features/service-orders/dashboard-config";

type DeliveryRowActionsProps = {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  statusCode: string;
  needsBilling: boolean;
  canUpdate: boolean;
  publicToken?: string | null;
};

export function DeliveryRowActions({
  orderId,
  orderNumber,
  customerName,
  customerPhone,
  customerWhatsapp,
  equipmentName,
  statusCode,
  needsBilling,
  canUpdate,
  publicToken,
}: DeliveryRowActionsProps) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const readyToPickUp = isReadyStatus(statusCode);
  const phone = contactPhone({ whatsapp: customerWhatsapp, phone: customerPhone });
  const link = trackingUrl(publicToken);
  const message = readyToPickUp
    ? ready({ customerName, orderNumber, equipmentName, trackingUrl: link })
    : delayed({ customerName, orderNumber, equipmentName, trackingUrl: link });
  const whatsappUrl = buildWhatsAppUrl(phone, message);

  const handleConfirmDelivery = () => {
    setErrorMessage(null);
    startTransition(async () => {
      const result = await updateServiceOrderStatus({
        serviceOrderId: orderId,
        statusCode: CLOSED_DELIVERY_STATUS_CODE,
        note: "Entregue ao cliente",
      });
      if (result.error) {
        setErrorMessage(result.error);
        return;
      }
      setConfirming(false);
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
            title="Enviar mensagem no WhatsApp"
            className="border-border bg-surface-elevated text-emerald-400 hover:border-emerald-500/40 hover:bg-emerald-500/10 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors"
          >
            <MessageCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">WhatsApp</span>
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
            <span className="hidden sm:inline">WhatsApp</span>
          </button>
        )}

        {readyToPickUp && needsBilling && (
          <Link
            href={`/ordens-de-servico/${orderId}#faturamento`}
            title="Faturar e entregar na ficha da O.S."
            className="bg-primary hover:bg-primary-dark inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-white transition-colors"
          >
            <PackageCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Entregar</span>
          </Link>
        )}

        {readyToPickUp && !needsBilling && canUpdate && !confirming && (
          <button
            type="button"
            onClick={() => {
              setErrorMessage(null);
              setConfirming(true);
            }}
            className="border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors"
          >
            <PackageCheck className="h-3.5 w-3.5 shrink-0" />
            <span>Entregar</span>
          </button>
        )}

        {readyToPickUp && !needsBilling && canUpdate && confirming && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isPending}
              onClick={handleConfirmDelivery}
              className="bg-emerald-600 hover:bg-emerald-700 inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>{isPending ? "Salvando..." : "Confirmar"}</span>
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => setConfirming(false)}
              title="Cancelar entrega"
              aria-label="Cancelar entrega"
              className="border-border bg-surface-elevated text-muted hover:text-foreground inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {errorMessage && (
        <p className="text-right text-[11px] font-medium text-red-400">{errorMessage}</p>
      )}
    </div>
  );
}

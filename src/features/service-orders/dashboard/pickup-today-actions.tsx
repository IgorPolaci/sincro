"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CalendarClock, Check, PackageCheck, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  scheduleServiceOrderPickup,
  updateServiceOrderStatus,
} from "@/features/service-orders/actions";
import {
  CLOSED_DELIVERY_STATUS_CODE,
  isReadyStatus,
} from "@/features/service-orders/dashboard-config";
import { SP_TIMEZONE } from "@/features/service-orders/dashboard-utils";

type PickupTodayActionsProps = {
  orderId: string;
  orderNumber: string;
  statusCode: string;
  needsBilling: boolean;
  canUpdate: boolean;
  initialPickupAt: string;
};

function toLocalInputSP(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SP_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== "literal") map[p.type] = p.value;
  }
  const hour = map.hour === "24" ? "00" : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}`;
}

export function PickupTodayActions({
  orderId,
  orderNumber,
  statusCode,
  needsBilling,
  canUpdate,
  initialPickupAt,
}: PickupTodayActionsProps) {
  const router = useRouter();
  const [confirmDeliver, setConfirmDeliver] = useState(false);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [nextPickup, setNextPickup] = useState(() => toLocalInputSP(initialPickupAt));
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const readyToPickUp = isReadyStatus(statusCode);

  const handleDeliver = () => {
    setErrorMessage(null);
    startTransition(async () => {
      const res = await updateServiceOrderStatus({
        serviceOrderId: orderId,
        statusCode: CLOSED_DELIVERY_STATUS_CODE,
        note: "Entregue ao cliente",
      });
      if (res.error) {
        setErrorMessage(res.error);
        return;
      }
      setConfirmDeliver(false);
      router.refresh();
    });
  };

  const handleReschedule = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    startTransition(async () => {
      const res = await scheduleServiceOrderPickup({
        serviceOrderId: orderId,
        pickupAt: nextPickup || null,
      });
      if (res.error) {
        setErrorMessage(res.error);
        return;
      }
      setRescheduleOpen(false);
      router.refresh();
    });
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {readyToPickUp && needsBilling && (
          <Link
            href={`/ordens-de-servico/${orderId}#faturamento`}
            className="bg-primary hover:bg-primary-dark inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-white transition-colors"
          >
            <PackageCheck className="h-3.5 w-3.5" />
            <span>Entregar</span>
          </Link>
        )}

        {readyToPickUp && !needsBilling && canUpdate && !confirmDeliver && (
          <button
            type="button"
            onClick={() => {
              setErrorMessage(null);
              setConfirmDeliver(true);
            }}
            className="border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25 inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors"
          >
            <PackageCheck className="h-3.5 w-3.5" />
            <span>Entregar</span>
          </button>
        )}

        {readyToPickUp && !needsBilling && canUpdate && confirmDeliver && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={isPending}
              onClick={handleDeliver}
              className="bg-emerald-600 hover:bg-emerald-700 inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold text-white transition-colors disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              <span>{isPending ? "Salvando..." : "Confirmar"}</span>
            </button>
            <button
              type="button"
              disabled={isPending}
              onClick={() => setConfirmDeliver(false)}
              aria-label="Cancelar"
              className="border-border bg-surface-elevated text-muted hover:text-foreground inline-flex h-8 w-8 items-center justify-center rounded-lg border"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {canUpdate && (
          <button
            type="button"
            onClick={() => {
              setErrorMessage(null);
              setRescheduleOpen(true);
            }}
            className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors"
          >
            <CalendarClock className="h-3.5 w-3.5" />
            <span>Reagendar</span>
          </button>
        )}
      </div>

      {errorMessage && !rescheduleOpen && (
        <p className="text-right text-[11px] font-medium text-red-400">{errorMessage}</p>
      )}

      {rescheduleOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby={`reschedule-title-${orderId}`}
        >
          <form
            onSubmit={handleReschedule}
            className="border-border bg-card text-foreground w-full max-w-sm space-y-4 rounded-xl border p-6 shadow-xl"
          >
            <div>
              <h3 id={`reschedule-title-${orderId}`} className="text-base font-bold">
                Reagendar retirada · {orderNumber}
              </h3>
              <p className="text-muted mt-1 text-xs">
                Defina o novo horário combinado com o cliente ou deixe em branco para desagendar.
              </p>
            </div>
            <input
              type="datetime-local"
              value={nextPickup}
              onChange={(e) => setNextPickup(e.target.value)}
              className="border-border bg-surface text-foreground focus:border-primary h-10 w-full rounded-lg border px-3 text-sm outline-none"
            />
            {errorMessage && <p className="text-xs font-medium text-red-400">{errorMessage}</p>}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={isPending}
                onClick={() => setRescheduleOpen(false)}
              >
                Voltar
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending ? "Salvando..." : "Salvar"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

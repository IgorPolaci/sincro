"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, MessageCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { trackingUrl } from "@/lib/tracking";
import { buildWhatsAppUrl, contactPhone } from "@/lib/whatsapp";
import { pickupScheduled } from "@/lib/whatsapp-templates";
import { scheduleServiceOrderPickup } from "./actions";
import { SP_TIMEZONE } from "./dashboard-utils";

type PickupScheduleCardProps = {
  serviceOrderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string | null;
  customerWhatsapp: string | null;
  equipmentName: string;
  initialPickupAt: string | null;
  publicToken: string | null;
  canUpdate: boolean;
};

function toLocalInputSP(iso: string | null): string {
  if (!iso) return "";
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

function quickSlotLocal(daysOffset: number, hourStr: string): string {
  const now = new Date();
  const base = new Date(now.getTime() + daysOffset * 24 * 60 * 60 * 1000);
  const datePart = new Intl.DateTimeFormat("en-CA", {
    timeZone: SP_TIMEZONE,
  }).format(base);
  return `${datePart}T${hourStr}`;
}

function formatScheduledReadable(localValue: string): string {
  if (!localValue) return "";
  const date = new Date(`${localValue}-03:00`);
  if (Number.isNaN(date.getTime())) return localValue;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

export function PickupScheduleCard({
  serviceOrderId,
  orderNumber,
  customerName,
  customerPhone,
  customerWhatsapp,
  equipmentName,
  initialPickupAt,
  publicToken,
  canUpdate,
}: PickupScheduleCardProps) {
  const router = useRouter();
  const [value, setValue] = useState(() => toLocalInputSP(initialPickupAt));
  const [note, setNote] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const phone = contactPhone({ whatsapp: customerWhatsapp, phone: customerPhone });
  const link = trackingUrl(publicToken);
  const readableDate = formatScheduledReadable(value);
  const whatsappUrl =
    value && phone
      ? buildWhatsAppUrl(
          phone,
          pickupScheduled({
            customerName,
            orderNumber,
            equipmentName,
            scheduledFormatted: readableDate,
            trackingUrl: link,
          }),
        )
      : null;

  const saveSchedule = (pickupAt: string | null) => {
    setError(null);
    setFeedback(null);
    startTransition(async () => {
      const res = await scheduleServiceOrderPickup({
        serviceOrderId,
        pickupAt,
        note: note.trim() || undefined,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      if (!pickupAt) {
        setValue("");
        setFeedback("Agendamento removido.");
      } else {
        setFeedback("Retirada agendada.");
      }
      setNote("");
      router.refresh();
    });
  };

  return (
    <div className="border-border bg-card space-y-3 rounded-xl border p-5 shadow-sm">
      <div className="flex items-center gap-2">
        <CalendarClock className="text-primary h-4 w-4 shrink-0" />
        <h2 className="text-sm font-semibold">Agendar retirada</h2>
      </div>

      {initialPickupAt ? (
        <p className="text-muted text-xs">
          Horário combinado:{" "}
          <strong className="text-foreground">
            {formatScheduledReadable(toLocalInputSP(initialPickupAt))}
          </strong>
        </p>
      ) : (
        <p className="text-muted text-xs">
          Combine data e hora com o cliente para priorizar a entrega na bancada.
        </p>
      )}

      {canUpdate && (
        <div className="space-y-2.5">
          <input
            type="datetime-local"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            aria-label="Data e hora agendada para retirada"
            className="border-border bg-surface text-foreground focus:border-primary h-9 w-full rounded-lg border px-2.5 text-xs outline-none"
          />

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setValue(quickSlotLocal(0, "18:00"))}
              className="border-border bg-surface-elevated text-foreground hover:bg-accent rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors"
            >
              Hoje 18h
            </button>
            <button
              type="button"
              onClick={() => setValue(quickSlotLocal(1, "10:00"))}
              className="border-border bg-surface-elevated text-foreground hover:bg-accent rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors"
            >
              Amanhã 10h
            </button>
          </div>

          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Observação opcional (ex.: retira com irmão)"
            maxLength={300}
            className="border-border bg-surface text-foreground focus:border-primary h-9 w-full rounded-lg border px-2.5 text-xs outline-none"
          />

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={!value || isPending}
              onClick={() => saveSchedule(value)}
              className="h-9 flex-1 text-xs"
            >
              {isPending ? "Salvando..." : "Salvar agendamento"}
            </Button>

            {initialPickupAt && (
              <Button
                type="button"
                variant="secondary"
                disabled={isPending}
                onClick={() => saveSchedule(null)}
                title="Desagendar retirada"
                className="h-9 px-3 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Desagendar
              </Button>
            )}
          </div>
        </div>
      )}

      {whatsappUrl && (
        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <MessageCircle className="h-3.5 w-3.5" />
          Enviar confirmação por WhatsApp
        </a>
      )}

      {feedback && <p className="text-xs font-medium text-emerald-400">{feedback}</p>}
      {error && <p className="text-xs font-medium text-red-400">{error}</p>}
    </div>
  );
}

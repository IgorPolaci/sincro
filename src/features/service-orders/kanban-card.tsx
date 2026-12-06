"use client";

import Link from "next/link";
import { CalendarClock, Clock, ExternalLink, History, Smartphone } from "lucide-react";
import { cn, formatCurrency, formatTimeElapsed } from "@/lib/utils";
import {
  getInitials,
  getStatusColorStyle,
  isBlockedBoardTarget,
  type KanbanOrder,
  type KanbanStatus,
} from "./board-utils";
import { classifyPickup, formatHourSP } from "./dashboard-utils";

type KanbanCardProps = {
  order: KanbanOrder;
  statusColor: string;
  statuses: ReadonlyArray<KanbanStatus>;
  isDragging: boolean;
  isPickupPriority: boolean;
  onDragStart: (e: React.DragEvent, orderId: string) => void;
  onDragEnd: () => void;
  onMove: (orderId: string, targetStatusCode: string) => void;
};

export function KanbanCard({
  order,
  statusColor,
  statuses,
  isDragging,
  isPickupPriority,
  onDragStart,
  onDragEnd,
  onMove,
}: KanbanCardProps) {
  const colorStyle = getStatusColorStyle(statusColor);
  const technicianInitials = getInitials(order.assigned_technician_name);
  const pickupState = order.pickup_scheduled_at
    ? classifyPickup({
        pickup_scheduled_at: order.pickup_scheduled_at,
        status_code: order.status_code,
      })
    : "none";

  return (
    <article
      draggable
      onDragStart={(e) => onDragStart(e, order.id)}
      onDragEnd={onDragEnd}
      className={cn(
        "group border-border bg-card hover:border-foreground/25 cursor-grab rounded-lg border border-l-[3px] p-2.5 transition-all active:cursor-grabbing",
        colorStyle.borderLeftClass,
        isDragging && "scale-[0.98] opacity-45",
        isPickupPriority && "ring-1 ring-amber-400/50",
      )}
    >
      {/* Linha 1: Nº da O.S. + Total */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link
            href={`/ordens-de-servico/${order.id}`}
            className="text-foreground hover:text-primary truncate text-xs font-bold tracking-tight"
          >
            {order.number}
          </Link>
          {isPickupPriority && (
            <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold tracking-wide text-amber-300 uppercase">
              Prioridade
            </span>
          )}
        </div>
        <span className="text-foreground shrink-0 text-xs font-semibold tabular-nums">
          {formatCurrency(order.total)}
        </span>
      </div>

      {/* Linha 2: Cliente */}
      <p
        className="text-foreground/90 mt-1 truncate text-xs font-medium"
        title={order.customer_name}
      >
        {order.customer_name}
      </p>

      {/* Linha 3: Equipamento (+ IMEI) */}
      <p
        className="text-muted mt-0.5 flex items-center gap-1 truncate text-[11px]"
        title={order.imei ? `${order.equipment_name} · IMEI ${order.imei}` : order.equipment_name}
      >
        <Smartphone className="h-3 w-3 shrink-0 opacity-75" />
        <span className="truncate">
          {order.equipment_name}
          {order.imei ? ` · ${order.imei}` : ""}
        </span>
      </p>

      {order.pickup_scheduled_at && pickupState !== "none" && (
        <p
          className={cn(
            "mt-1 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
            pickupState === "overdue"
              ? "bg-red-500/15 text-red-300"
              : "bg-cyan-500/15 text-cyan-300",
          )}
          title="Retirada agendada"
        >
          <CalendarClock className="h-3 w-3 shrink-0" />
          Retirada: {formatHourSP(order.pickup_scheduled_at)}
          {pickupState === "overdue" ? " (atrasada)" : ""}
        </p>
      )}

      {/* Rodapé: tempo no status, avatar técnico, links e mover */}
      <div className="border-border/70 mt-2 flex items-center justify-between gap-1.5 border-t pt-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1 text-[10px] font-medium tabular-nums",
              isPickupPriority ? "text-amber-300" : "text-muted",
            )}
            title="Tempo no status atual"
          >
            <Clock className="h-3 w-3 shrink-0" />
            {formatTimeElapsed(order.status_entered_at)}
          </span>
          <span
            className="border-border bg-surface-elevated text-foreground inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[9px] font-bold"
            title={order.assigned_technician_name ?? "Sem técnico atribuído"}
          >
            {technicianInitials}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <Link
            href={`/ordens-de-servico/${order.id}`}
            aria-label={`Abrir ficha da O.S. ${order.number}`}
            title="Abrir ficha"
            className="text-muted hover:bg-accent hover:text-foreground inline-flex h-6 w-6 items-center justify-center rounded transition-colors"
          >
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
          <Link
            href={`/ordens-de-servico/${order.id}#historico`}
            aria-label={`Histórico da O.S. ${order.number}`}
            title="Histórico"
            className="text-muted hover:bg-accent hover:text-foreground inline-flex h-6 w-6 items-center justify-center rounded transition-colors"
          >
            <History className="h-3.5 w-3.5" />
          </Link>
          <select
            aria-label={`Mover O.S. ${order.number} para`}
            value=""
            onChange={(e) => {
              const target = e.target.value;
              if (target) {
                onMove(order.id, target);
              }
            }}
            className="border-border bg-surface-elevated text-muted focus:border-primary h-6 max-w-[92px] rounded border px-1 text-[10px] font-medium outline-none"
          >
            <option value="">Mover para…</option>
            {statuses
              .filter((s) => s.code !== order.status_code)
              .map((s) => (
                <option key={s.id} value={s.code}>
                  {isBlockedBoardTarget(s.code) ? `${s.name} (ficha)` : s.name}
                </option>
              ))}
          </select>
        </div>
      </div>
    </article>
  );
}

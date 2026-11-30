"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  AlertCircle,
  Clock,
  ExternalLink,
  History,
  Smartphone,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { updateServiceOrderStatus } from "./actions";
import { formatCurrency, formatTimeElapsed } from "@/lib/utils";

export type KanbanStatus = {
  id: string;
  code: string;
  name: string;
  color: string;
  position: number;
  is_final: boolean;
};

export type KanbanOrder = {
  id: string;
  number: string;
  equipment_name: string;
  imei: string | null;
  total: number | string;
  created_at: string;
  status_id: string;
  status_code: string;
  status_entered_at: string;
  customer_name: string;
  customer_document: string | null;
};

type Props = {
  statuses: KanbanStatus[];
  initialOrders: KanbanOrder[];
  activeStatusFilter?: string;
};

const toneFromColor = (color: string): "neutral" | "success" | "warning" | "danger" => {
  if (color === "emerald" || color === "cyan") return "success";
  if (color === "amber" || color === "orange" || color === "violet" || color === "blue") return "warning";
  if (color === "red") return "danger";
  return "neutral";
};

export function ServiceOrdersKanban({
  statuses,
  initialOrders,
  activeStatusFilter,
}: Props) {
  const [orders, setOrders] = useState<KanbanOrder[]>(initialOrders);
  const [prevInitial, setPrevInitial] = useState<KanbanOrder[]>(initialOrders);
  if (initialOrders !== prevInitial) {
    setPrevInitial(initialOrders);
    setOrders(initialOrders);
  }

  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const [dragOverColumnCode, setDragOverColumnCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cancellationTarget, setCancellationTarget] = useState<{ orderId: string; targetCode: string } | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [, startTransition] = useTransition();
  const highlightedColumnRef = useRef<HTMLDivElement | null>(null);

  // Scroll to activeStatusFilter column on mount if present
  useEffect(() => {
    if (activeStatusFilter && highlightedColumnRef.current) {
      highlightedColumnRef.current.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }
  }, [activeStatusFilter]);

  async function applyStatusChange(orderId: string, targetStatusCode: string, note?: string) {
    const targetStatus = statuses.find((s) => s.code === targetStatusCode);
    if (!targetStatus) return;

    // If target is CANCELADO and no note is provided, open cancellation dialog
    if (targetStatusCode === "CANCELADO" && (!note || !note.trim())) {
      setCancellationTarget({ orderId, targetCode: targetStatusCode });
      return;
    }

    const previousOrders = [...orders];

    // Optimistic update
    setOrders((current) =>
      current.map((order) =>
        order.id === orderId
          ? {
              ...order,
              status_id: targetStatus.id,
              status_code: targetStatus.code,
              status_entered_at: new Date().toISOString(),
            }
          : order,
      ),
    );
    setErrorMessage(null);

    startTransition(async () => {
      const res = await updateServiceOrderStatus({
        serviceOrderId: orderId,
        statusCode: targetStatusCode,
        note,
      });

      if (res.error) {
        // Rollback to previous state on failure/conflict
        setOrders(previousOrders);
        setErrorMessage(`Falha na alteração: ${res.error}. O quadro foi reconciliado.`);
      }
    });
  }

  function handleDragStart(e: React.DragEvent, orderId: string) {
    e.dataTransfer.setData("text/plain", orderId);
    e.dataTransfer.effectAllowed = "move";
    setDraggedOrderId(orderId);
  }

  function handleDragEnd() {
    setDraggedOrderId(null);
    setDragOverColumnCode(null);
  }

  function handleDragOver(e: React.DragEvent, columnCode: string) {
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    if (dragOverColumnCode !== columnCode) {
      setDragOverColumnCode(columnCode);
    }
  }

  function handleDragLeave(e: React.DragEvent, columnCode: string) {
    if (dragOverColumnCode === columnCode) {
      setDragOverColumnCode(null);
    }
  }

  function handleDrop(e: React.DragEvent, targetCode: string) {
    e.preventDefault();
    setDragOverColumnCode(null);
    const orderId = e.dataTransfer.getData("text/plain") || draggedOrderId;
    if (!orderId) return;

    const currentOrder = orders.find((o) => o.id === orderId);
    if (!currentOrder || currentOrder.status_code === targetCode) return;

    applyStatusChange(orderId, targetCode);
  }

  return (
    <div className="space-y-4">
      {errorMessage && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5 text-red-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <Button variant="ghost" className="h-8 px-2 text-xs" onClick={() => setErrorMessage(null)}>
            Fechar
          </Button>
        </div>
      )}

      {/* Cancellation note dialog modal */}
      {cancellationTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border bg-white p-6 shadow-xl">
            <h3 className="text-lg font-bold">Motivo do cancelamento</h3>
            <p className="mt-1 text-sm text-muted">
              É obrigatório informar o motivo para registrar o cancelamento da ordem de serviço.
            </p>
            <textarea
              required
              rows={3}
              value={cancellationReason}
              onChange={(e) => setCancellationReason(e.target.value)}
              placeholder="Descreva o motivo..."
              className="mt-4 w-full rounded-lg border p-3 text-sm focus:border-primary focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setCancellationTarget(null);
                  setCancellationReason("");
                }}
              >
                Voltar
              </Button>
              <Button
                disabled={!cancellationReason.trim()}
                onClick={() => {
                  const target = cancellationTarget;
                  const reason = cancellationReason;
                  setCancellationTarget(null);
                  setCancellationReason("");
                  applyStatusChange(target.orderId, target.targetCode, reason);
                }}
              >
                Confirmar cancelamento
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Kanban Board Container */}
      <div
        className="flex gap-4 overflow-x-auto pb-6 pt-2"
        style={{ scrollSnapType: "x mandatory" }}
        role="region"
        aria-label="Quadro Kanban de Ordens de Serviço"
      >
        {statuses.map((status) => {
          const isHighlighted = activeStatusFilter === status.code;
          const isAguardandoRetirada = status.code === "AGUARDANDO_RETIRADA";

          // Filter orders for this column
          const columnOrders = orders.filter((o) => o.status_code === status.code);

          // In "Aguardando retirada", prioritize oldest entries in this stage (oldest entered_at first)
          if (isAguardandoRetirada) {
            columnOrders.sort((a, b) => {
              const timeA = new Date(a.status_entered_at || a.created_at).getTime();
              const timeB = new Date(b.status_entered_at || b.created_at).getTime();
              return timeA - timeB;
            });
          }

          const isOver = dragOverColumnCode === status.code;

          return (
            <div
              key={status.id}
              ref={isHighlighted ? highlightedColumnRef : undefined}
              onDragOver={(e) => handleDragOver(e, status.code)}
              onDragLeave={(e) => handleDragLeave(e, status.code)}
              onDrop={(e) => handleDrop(e, status.code)}
              className={`flex w-80 shrink-0 flex-col rounded-2xl border transition ${
                isHighlighted
                  ? "border-primary ring-2 ring-primary/20 bg-slate-50/80"
                  : isOver
                    ? "border-primary/80 bg-blue-50/50"
                    : "border-slate-200 bg-slate-50/50"
              }`}
              style={{ scrollSnapAlign: "start" }}
              data-status={status.code}
            >
              {/* Column Header */}
              <div className="flex items-center justify-between border-b bg-white px-4 py-3.5 rounded-t-2xl">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2.5 w-2.5 rounded-full ${
                      status.color === "emerald"
                        ? "bg-emerald-500"
                        : status.color === "cyan"
                          ? "bg-cyan-500"
                          : status.color === "blue"
                            ? "bg-blue-500"
                            : status.color === "amber" || status.color === "orange"
                              ? "bg-amber-500"
                              : status.color === "red"
                                ? "bg-red-500"
                                : "bg-slate-400"
                    }`}
                  />
                  <h3 className="text-sm font-bold tracking-tight text-slate-800">{status.name}</h3>
                </div>
                <Badge tone={toneFromColor(status.color)}>
                  {columnOrders.length}
                </Badge>
              </div>

              {/* Column Drop Zone / Card List */}
              <div className="flex-1 space-y-3 p-3 min-h-[420px]">
                {columnOrders.length === 0 ? (
                  <div className="flex h-32 items-center justify-center rounded-xl border border-dashed border-slate-200 text-center text-xs text-muted">
                    {isOver ? "Solte para mover aqui" : "Nenhuma O.S. nesta etapa"}
                  </div>
                ) : (
                  columnOrders.map((order, idx) => {
                    const timeInStatus = formatTimeElapsed(order.status_entered_at || order.created_at);
                    const isOldestInQueue = isAguardandoRetirada && idx === 0;

                    return (
                      <div
                        key={order.id}
                        draggable
                        onDragStart={(e) => handleDragStart(e, order.id)}
                        onDragEnd={handleDragEnd}
                        className={`group relative rounded-xl border bg-white p-4 shadow-sm transition hover:border-slate-400 hover:shadow-md cursor-grab active:cursor-grabbing ${
                          isOldestInQueue ? "border-amber-300 ring-1 ring-amber-200" : "border-slate-200"
                        }`}
                        tabIndex={0}
                        aria-label={`O.S. ${order.number}, ${order.customer_name}, ${order.equipment_name}`}
                      >
                        {isOldestInQueue && (
                          <div className="mb-2 inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            <Clock className="h-3 w-3" />
                            Prioridade: Entrada mais antiga na fila
                          </div>
                        )}

                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-sm text-slate-900">{order.number}</span>
                          <span className="text-xs font-semibold text-slate-700">
                            {formatCurrency(order.total)}
                          </span>
                        </div>

                        <div className="mt-2 space-y-1 text-xs text-slate-600">
                          <div className="flex items-center gap-1.5 truncate font-medium text-slate-800">
                            <User className="h-3.5 w-3.5 text-muted shrink-0" />
                            <span className="truncate">{order.customer_name}</span>
                          </div>
                          <div className="flex items-center gap-1.5 truncate">
                            <Smartphone className="h-3.5 w-3.5 text-muted shrink-0" />
                            <span className="truncate">{order.equipment_name}</span>
                            {order.imei && <span className="text-muted">({order.imei})</span>}
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-muted pt-1">
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>No status {timeInStatus}</span>
                          </div>
                        </div>

                        {/* Actions: Links and Accessible Status Changer */}
                        <div className="mt-4 flex items-center justify-between border-t pt-2.5 text-xs">
                          <div className="flex items-center gap-2">
                            <Link
                              href={`/ordens-de-servico/${order.id}`}
                              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
                              title="Abrir ficha da O.S."
                            >
                              <span>Ficha</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                            <span className="text-slate-300">·</span>
                            <Link
                              href={`/ordens-de-servico/${order.id}?aba=historico`}
                              className="inline-flex items-center gap-1 text-muted hover:text-slate-700"
                              title="Abrir histórico da O.S."
                            >
                              <History className="h-3 w-3" />
                              <span>Histórico</span>
                            </Link>
                          </div>

                          {/* Accessible status changer for keyboard/mobile */}
                          <div className="relative">
                            <select
                              aria-label={`Alterar status da ${order.number}`}
                              value={order.status_code}
                              onChange={(e) => applyStatusChange(order.id, e.target.value)}
                              className="h-7 rounded border border-slate-200 bg-slate-50 px-2 text-[11px] font-medium text-slate-700 focus:border-primary focus:outline-none"
                            >
                              <option value="" disabled>
                                Mover para...
                              </option>
                              {statuses.map((s) => (
                                <option key={s.id} value={s.code} disabled={s.code === order.status_code}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

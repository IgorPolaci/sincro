"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import { AlertCircle, ChevronDown, Lock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { loadMoreServiceOrders, updateServiceOrderStatus } from "./actions";
import {
  getStatusColorStyle,
  groupOrdersByStatus,
  isBlockedBoardTarget,
  mergeUniqueOrders,
  type KanbanOrder,
  type KanbanStatus,
} from "./board-utils";
import type { BoardQuickFilter } from "./dashboard-config";
import { KanbanCard } from "./kanban-card";

export type { KanbanOrder, KanbanStatus } from "./board-utils";

type Props = {
  statuses: KanbanStatus[];
  initialOrders: KanbanOrder[];
  initialTotalByStatus: Record<string, number>;
  q: string;
  activeStatusFilter?: string;
  filtro?: BoardQuickFilter;
  tecnico?: string;
};

export function ServiceOrdersKanban({
  statuses,
  initialOrders,
  initialTotalByStatus,
  q,
  activeStatusFilter,
  filtro,
  tecnico,
}: Props) {
  const [orders, setOrders] = useState<KanbanOrder[]>(initialOrders);
  const [totalByStatus, setTotalByStatus] =
    useState<Record<string, number>>(initialTotalByStatus);

  const [prevSyncKey, setPrevSyncKey] = useState(() => ({
    initialOrders,
    initialTotalByStatus,
  }));
  if (
    initialOrders !== prevSyncKey.initialOrders ||
    initialTotalByStatus !== prevSyncKey.initialTotalByStatus
  ) {
    setPrevSyncKey({ initialOrders, initialTotalByStatus });
    setOrders(initialOrders);
    setTotalByStatus(initialTotalByStatus);
  }

  const [draggedOrderId, setDraggedOrderId] = useState<string | null>(null);
  const [dragOverColumnCode, setDragOverColumnCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadingColumnCode, setLoadingColumnCode] = useState<string | null>(null);
  const [cancellationTarget, setCancellationTarget] = useState<{
    orderId: string;
    targetCode: string;
  } | null>(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [, startTransition] = useTransition();

  const highlightedColumnRef = useRef<HTMLDivElement | null>(null);
  const columnBodyRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const scrollSnapshotRef = useRef<Record<string, number> | null>(null);

  useEffect(() => {
    if (activeStatusFilter && highlightedColumnRef.current) {
      highlightedColumnRef.current.scrollIntoView({
        behavior: "smooth",
        inline: "center",
        block: "nearest",
      });
    }
  }, [activeStatusFilter]);

  useLayoutEffect(() => {
    const snapshot = scrollSnapshotRef.current;
    if (!snapshot) return;
    for (const [code, top] of Object.entries(snapshot)) {
      const el = columnBodyRefs.current[code];
      if (el) {
        el.scrollTop = top;
      }
    }
    scrollSnapshotRef.current = null;
  }, [orders]);

  const captureScrollPositions = () => {
    const snapshot: Record<string, number> = {};
    for (const [code, el] of Object.entries(columnBodyRefs.current)) {
      if (el) {
        snapshot[code] = el.scrollTop;
      }
    }
    scrollSnapshotRef.current = snapshot;
  };

  const ordersByStatus = useMemo(
    () => groupOrdersByStatus(statuses, orders),
    [statuses, orders],
  );

  const handleMoveOrder = (orderId: string, targetStatusCode: string, note?: string) => {
    setErrorMessage(null);
    const currentOrder = orders.find((o) => o.id === orderId);
    if (!currentOrder || currentOrder.status_code === targetStatusCode) return;

    if (isBlockedBoardTarget(targetStatusCode)) {
      setErrorMessage("Use a ficha da O.S. para faturar/estornar.");
      return;
    }

    if (targetStatusCode === "CANCELADO" && !note) {
      setCancellationTarget({ orderId, targetCode: targetStatusCode });
      setCancellationReason("");
      return;
    }

    const targetStatus = statuses.find((s) => s.code === targetStatusCode);
    if (!targetStatus) return;

    const sourceStatusCode = currentOrder.status_code;
    const previousOrders = orders;
    const previousTotals = totalByStatus;

    captureScrollPositions();

    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
            ...o,
            status_id: targetStatus.id,
            status_code: targetStatus.code,
            status_entered_at: new Date().toISOString(),
          }
          : o,
      ),
    );

    setTotalByStatus((prev) => ({
      ...prev,
      [sourceStatusCode]: Math.max(0, (prev[sourceStatusCode] ?? 1) - 1),
      [targetStatusCode]: (prev[targetStatusCode] ?? 0) + 1,
    }));

    startTransition(async () => {
      const result = await updateServiceOrderStatus({
        serviceOrderId: orderId,
        statusCode: targetStatusCode,
        note,
      });

      if (result.error) {
        captureScrollPositions();
        setOrders(previousOrders);
        setTotalByStatus(previousTotals);
        setErrorMessage(result.error);
      }
    });
  };

  const handleLoadMore = async (statusCode: string) => {
    const currentCount = (ordersByStatus[statusCode] ?? []).length;
    if (loadingColumnCode === statusCode) return;

    setErrorMessage(null);
    setLoadingColumnCode(statusCode);
    captureScrollPositions();

    try {
      const result = await loadMoreServiceOrders({
        statusCode,
        offset: currentCount,
        q,
        filtro,
        tecnico,
      });

      if (result.error) {
        setErrorMessage(result.error);
        return;
      }

      if (result.orders) {
        setOrders((prev) => mergeUniqueOrders(prev, result.orders!));
      }
      if (typeof result.total === "number") {
        const nextTotal = result.total;
        setTotalByStatus((prev) => ({
          ...prev,
          [statusCode]: nextTotal,
        }));
      }
    } finally {
      setLoadingColumnCode(null);
    }
  };

  const handleDragStart = (e: React.DragEvent, orderId: string) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", orderId);
    setDraggedOrderId(orderId);
  };

  const handleDragOver = (e: React.DragEvent, statusCode: string) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = isBlockedBoardTarget(statusCode) ? "none" : "move";
    if (dragOverColumnCode !== statusCode) {
      setDragOverColumnCode(statusCode);
    }
  };

  const handleDragLeave = (e: React.DragEvent, statusCode: string) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node) && dragOverColumnCode === statusCode) {
      setDragOverColumnCode(null);
    }
  };

  const handleDrop = (e: React.DragEvent, statusCode: string) => {
    e.preventDefault();
    setDragOverColumnCode(null);
    const orderId = e.dataTransfer.getData("text/plain") || draggedOrderId;
    setDraggedOrderId(null);

    if (orderId) {
      handleMoveOrder(orderId, statusCode);
    }
  };

  const confirmCancellation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancellationTarget) return;
    if (cancellationReason.trim().length < 5) {
      setErrorMessage("Informe um motivo com pelo menos 5 caracteres para cancelar.");
      return;
    }
    const { orderId, targetCode } = cancellationTarget;
    const reason = cancellationReason.trim();
    setCancellationTarget(null);
    setCancellationReason("");
    handleMoveOrder(orderId, targetCode, reason);
  };

  return (
    <div className="os-board-shell flex min-h-0 flex-1 flex-col gap-2.5">
      {errorMessage && (
        <div className="flex shrink-0 items-center justify-between gap-3 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300">
          <div className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMessage(null)}
            className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold hover:bg-red-500/20"
          >
            <X className="h-3.5 w-3.5" />
            Fechar
          </button>
        </div>
      )}

      {/* Trilho horizontal do quadro Kanban */}
      <div className="os-scrollbar flex min-h-0 flex-1 snap-x snap-mandatory gap-3 overflow-x-auto overflow-y-hidden pb-1.5 md:snap-none">
        {statuses.map((status) => {
          const columnOrders = ordersByStatus[status.code] ?? [];
          const totalCount = totalByStatus[status.code] ?? columnOrders.length;
          const isHighlighted = activeStatusFilter === status.code;
          const isDropTarget = dragOverColumnCode === status.code;
          const isBlocked = isBlockedBoardTarget(status.code);
          const colorStyle = getStatusColorStyle(status.color);
          const remaining = Math.max(0, totalCount - columnOrders.length);
          const isLoadingMore = loadingColumnCode === status.code;

          return (
            <section
              key={status.code}
              ref={isHighlighted ? highlightedColumnRef : undefined}
              onDragOver={(e) => handleDragOver(e, status.code)}
              onDragLeave={(e) => handleDragLeave(e, status.code)}
              onDrop={(e) => handleDrop(e, status.code)}
              aria-label={`Coluna ${status.name}`}
              className={`border-border bg-surface flex h-full min-h-0 w-[85vw] shrink-0 snap-start flex-col overflow-hidden rounded-xl border transition-all md:w-[288px] ${isHighlighted ? "ring-primary ring-2" : ""
                } ${isDropTarget
                  ? isBlocked
                    ? "ring-2 ring-amber-400/70"
                    : "border-primary/60 bg-surface-elevated"
                  : ""
                }`}
            >
              {/* Cabeçalho fixo da coluna */}
              <header className="border-border bg-surface-elevated flex shrink-0 items-center justify-between gap-2 rounded-t-xl border-b px-3 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${colorStyle.dotClass}`} />
                  <h2 className="text-foreground truncate text-xs font-bold tracking-wide">
                    {status.name}
                  </h2>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {isBlocked && (
                    <span
                      title="Use a ficha da O.S. para faturar ou estornar"
                      className="text-muted inline-flex items-center"
                    >
                      <Lock className="h-3 w-3" />
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums ${colorStyle.badgeClass}`}
                  >
                    {totalCount}
                  </span>
                </div>
              </header>

              {/* Corpo rolável independente */}
              <div
                ref={(el) => {
                  columnBodyRefs.current[status.code] = el;
                }}
                className="os-scrollbar min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain p-2"
              >
                {columnOrders.length === 0 ? (
                  <div className="border-border/70 text-muted flex h-24 items-center justify-center rounded-lg border border-dashed text-xs">
                    Nenhuma O.S.
                  </div>
                ) : (
                  columnOrders.map((order, index) => (
                    <KanbanCard
                      key={order.id}
                      order={order}
                      statusColor={status.color}
                      statuses={statuses}
                      isDragging={draggedOrderId === order.id}
                      isPickupPriority={status.code === "AGUARDANDO_RETIRADA" && index === 0}
                      onDragStart={handleDragStart}
                      onDragEnd={() => {
                        setDraggedOrderId(null);
                        setDragOverColumnCode(null);
                      }}
                      onMove={(id, targetCode) => handleMoveOrder(id, targetCode)}
                    />
                  ))
                )}

                {remaining > 0 && (
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => handleLoadMore(status.code)}
                    className="border-border bg-surface-elevated text-muted hover:bg-accent hover:text-foreground flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:opacity-50"
                  >
                    <ChevronDown className="h-3.5 w-3.5" />
                    {isLoadingMore
                      ? "Carregando…"
                      : `Carregar mais (${remaining} restante${remaining === 1 ? "" : "s"})`}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>

      {/* Modal de motivo para cancelamento */}
      {cancellationTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={confirmCancellation}
            className="border-border bg-card text-foreground w-full max-w-md space-y-4 rounded-xl border p-6 shadow-xl"
          >
            <div>
              <h3 className="text-base font-bold">Cancelar Ordem de Serviço</h3>
              <p className="text-muted mt-1 text-xs">
                Informe o motivo do cancelamento. Este registro é definitivo e ficará no histórico da O.S.
              </p>
            </div>
            <textarea
              required
              minLength={5}
              rows={3}
              value={cancellationReason}
              onChange={(e) => setCancellationReason(e.target.value)}
              placeholder="Ex.: Cliente desistiu do reparo após orçamento."
              className="border-border bg-surface text-foreground focus:border-primary w-full rounded-lg border p-3 text-sm outline-none"
            />
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setCancellationTarget(null);
                  setCancellationReason("");
                }}
              >
                Voltar
              </Button>
              <Button type="submit" className="bg-red-600 text-white hover:bg-red-700">
                Confirmar cancelamento
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Check,
  EyeOff,
  Pencil,
  Plus,
  RotateCcw,
  Settings2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SERVICE_ORDER_STATUS_COLORS,
  type ServiceOrderStatusColor,
} from "@/lib/validations/service-order";
import {
  reorderServiceOrderStatusesAction,
  saveServiceOrderStatusAction,
  toggleServiceOrderStatusActiveAction,
} from "./actions";
import {
  STATUS_COLOR_PALETTE,
  getStatusColorStyle,
  reorderStatusIds,
  type KanbanStatus,
} from "./board-utils";

type ColumnSettingsProps = {
  activeStatuses: KanbanStatus[];
  hiddenStatuses: KanbanStatus[];
};

export function ColumnSettings({
  activeStatuses: initialActive,
  hiddenStatuses: initialHidden,
}: ColumnSettingsProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [activeStatuses, setActiveStatuses] = useState<KanbanStatus[]>(initialActive);
  const [hiddenStatuses, setHiddenStatuses] = useState<KanbanStatus[]>(initialHidden);
  const [prevPropsKey, setPrevPropsKey] = useState(
    JSON.stringify([initialActive, initialHidden]),
  );

  const currentPropsKey = JSON.stringify([initialActive, initialHidden]);
  if (currentPropsKey !== prevPropsKey) {
    setPrevPropsKey(currentPropsKey);
    setActiveStatuses(initialActive);
    setHiddenStatuses(initialHidden);
  }

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editColor, setEditColor] = useState<ServiceOrderStatusColor>("slate");

  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState<ServiceOrderStatusColor>("blue");

  const [orderDirty, setOrderDirty] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [feedbackSuccess, setFeedbackSuccess] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const clearFeedback = () => {
    setFeedbackError(null);
    setFeedbackSuccess(null);
  };

  const handleOpen = () => {
    setActiveStatuses(initialActive);
    setHiddenStatuses(initialHidden);
    setOrderDirty(false);
    setEditingId(null);
    clearFeedback();
    setIsOpen(true);
  };

  const handleMove = (index: number, direction: -1 | 1) => {
    const nextIndex = index + direction;
    const ids = activeStatuses.map((s) => s.id);
    const reorderedIds = reorderStatusIds(ids, index, nextIndex);
    const byId = new Map(activeStatuses.map((s) => [s.id, s]));
    const reordered = reorderedIds
      .map((id) => byId.get(id))
      .filter((s): s is KanbanStatus => Boolean(s));
    setActiveStatuses(reordered);
    setOrderDirty(true);
    clearFeedback();
  };

  const handleSaveOrder = () => {
    clearFeedback();
    startTransition(async () => {
      const result = await reorderServiceOrderStatusesAction({
        statusIds: activeStatuses.map((s) => s.id),
      });
      if (result.error) {
        setFeedbackError(result.error);
        return;
      }
      if (result.statuses) {
        setActiveStatuses(result.statuses);
      }
      setOrderDirty(false);
      setFeedbackSuccess("Ordem das colunas atualizada.");
      router.refresh();
    });
  };

  const startEditing = (status: KanbanStatus) => {
    clearFeedback();
    setEditingId(status.id);
    setEditName(status.name);
    const color = SERVICE_ORDER_STATUS_COLORS.includes(
      status.color as ServiceOrderStatusColor,
    )
      ? (status.color as ServiceOrderStatusColor)
      : "slate";
    setEditColor(color);
  };

  const handleSaveEdit = (statusId: string) => {
    clearFeedback();
    startTransition(async () => {
      const result = await saveServiceOrderStatusAction({
        statusId,
        name: editName,
        color: editColor,
      });
      if (result.error) {
        setFeedbackError(result.error);
        return;
      }
      if (result.status) {
        setActiveStatuses((prev) =>
          prev.map((item) => (item.id === statusId ? result.status! : item)),
        );
        setHiddenStatuses((prev) =>
          prev.map((item) => (item.id === statusId ? result.status! : item)),
        );
      }
      setEditingId(null);
      setFeedbackSuccess("Coluna atualizada.");
      router.refresh();
    });
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    startTransition(async () => {
      const result = await saveServiceOrderStatusAction({
        name: newName,
        color: newColor,
      });
      if (result.error) {
        setFeedbackError(result.error);
        return;
      }
      if (result.status) {
        setActiveStatuses((prev) => [...prev, result.status!]);
      }
      setNewName("");
      setFeedbackSuccess("Nova coluna criada.");
      router.refresh();
    });
  };

  const handleToggleActive = (status: KanbanStatus, active: boolean) => {
    clearFeedback();
    startTransition(async () => {
      const result = await toggleServiceOrderStatusActiveAction({
        statusId: status.id,
        active,
      });
      if (result.error) {
        setFeedbackError(result.error);
        return;
      }
      if (result.status) {
        if (active) {
          setHiddenStatuses((prev) => prev.filter((item) => item.id !== status.id));
          setActiveStatuses((prev) => [...prev, result.status!]);
          setFeedbackSuccess(`Coluna "${result.status.name}" restaurada.`);
        } else {
          setActiveStatuses((prev) => prev.filter((item) => item.id !== status.id));
          setHiddenStatuses((prev) => [...prev, result.status!]);
          setFeedbackSuccess(`Coluna "${result.status.name}" ocultada.`);
        }
      }
      setOrderDirty(false);
      router.refresh();
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        onClick={handleOpen}
        className="h-9 gap-1.5 px-3 text-xs"
      >
        <Settings2 className="h-3.5 w-3.5" />
        Colunas
      </Button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="column-settings-title"
        >
          <div className="border-border bg-card text-foreground flex max-h-[88dvh] w-full max-w-2xl flex-col rounded-xl border shadow-2xl">
            <div className="border-border flex items-center justify-between border-b px-5 py-4">
              <div>
                <h2 id="column-settings-title" className="text-base font-bold">
                  Configurar colunas do quadro
                </h2>
                <p className="text-muted text-xs">
                  Adicione etapas personalizadas, renomeie, escolha cores, reordene ou oculte colunas sem O.S.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                aria-label="Fechar configuração de colunas"
                className="text-muted hover:bg-accent hover:text-foreground rounded-lg p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="os-scrollbar flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {feedbackError && (
                <div className="flex items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{feedbackError}</span>
                </div>
              )}

              {feedbackSuccess && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
                  <Check className="h-4 w-4 shrink-0" />
                  <span>{feedbackSuccess}</span>
                </div>
              )}

              {/* Nova coluna */}
              <form
                onSubmit={handleCreate}
                className="border-border bg-surface-elevated space-y-3 rounded-xl border p-3.5"
              >
                <p className="text-xs font-semibold uppercase tracking-wide">Adicionar coluna</p>
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Ex.: Aguardando peça"
                    maxLength={40}
                    required
                    className="border-border bg-card text-foreground h-9 flex-1 rounded-lg border px-3 text-sm outline-none"
                  />
                  <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Cor da nova coluna">
                    {SERVICE_ORDER_STATUS_COLORS.map((colorKey) => {
                      const entry = STATUS_COLOR_PALETTE[colorKey];
                      const selected = newColor === colorKey;
                      return (
                        <button
                          key={colorKey}
                          type="button"
                          onClick={() => setNewColor(colorKey)}
                          title={entry.label}
                          aria-label={`Cor ${entry.label}`}
                          aria-checked={selected}
                          role="radio"
                          className={`border-border flex h-7 w-7 items-center justify-center rounded-full border transition-transform ${
                            selected ? "ring-primary scale-110 ring-2" : "opacity-80 hover:opacity-100"
                          }`}
                        >
                          <span className={`h-4 w-4 rounded-full ${entry.dotClass}`} />
                        </button>
                      );
                    })}
                  </div>
                  <Button type="submit" disabled={isPending || newName.trim().length < 2} className="h-9 gap-1.5 px-3 text-xs">
                    <Plus className="h-3.5 w-3.5" />
                    Criar
                  </Button>
                </div>
              </form>

              {/* Colunas ativas */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-muted text-xs font-semibold uppercase tracking-wide">
                    Colunas ativas ({activeStatuses.length})
                  </h3>
                  {orderDirty && (
                    <Button
                      type="button"
                      onClick={handleSaveOrder}
                      disabled={isPending}
                      className="h-8 px-3 text-xs"
                    >
                      Salvar ordem
                    </Button>
                  )}
                </div>

                <ul className="space-y-2">
                  {activeStatuses.map((status, index) => {
                    const colorStyle = getStatusColorStyle(status.color);
                    const isEditing = editingId === status.id;
                    const isLastActive = activeStatuses.length <= 1;

                    return (
                      <li
                        key={status.id}
                        className="border-border bg-surface rounded-lg border px-3 py-2.5"
                      >
                        {isEditing ? (
                          <ColumnInlineEditor
                            editName={editName}
                            editColor={editColor}
                            isPending={isPending}
                            onNameChange={setEditName}
                            onColorChange={setEditColor}
                            onCancel={() => setEditingId(null)}
                            onSave={() => handleSaveEdit(status.id)}
                          />
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${colorStyle.dotClass}`} />
                              <span className="truncate text-sm font-medium">{status.name}</span>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleMove(index, -1)}
                                disabled={isPending || index === 0}
                                aria-label={`Mover ${status.name} para cima`}
                                className="text-muted hover:bg-accent hover:text-foreground rounded p-1.5 disabled:opacity-30"
                              >
                                <ArrowUp className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleMove(index, 1)}
                                disabled={isPending || index === activeStatuses.length - 1}
                                aria-label={`Mover ${status.name} para baixo`}
                                className="text-muted hover:bg-accent hover:text-foreground rounded p-1.5 disabled:opacity-30"
                              >
                                <ArrowDown className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditing(status)}
                                disabled={isPending}
                                aria-label={`Editar coluna ${status.name}`}
                                className="text-muted hover:bg-accent hover:text-foreground rounded p-1.5"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(status, false)}
                                disabled={isPending || isLastActive}
                                aria-label={`Ocultar coluna ${status.name}`}
                                title={
                                  isLastActive
                                    ? "Mantenha ao menos uma coluna ativa"
                                    : "Ocultar coluna (somente sem O.S.)"
                                }
                                className="text-muted hover:bg-accent rounded p-1.5 hover:text-red-300 disabled:opacity-30"
                              >
                                <EyeOff className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Colunas ocultas */}
              {hiddenStatuses.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-muted text-xs font-semibold uppercase tracking-wide">
                    Colunas ocultas ({hiddenStatuses.length})
                  </h3>
                  <ul className="space-y-2">
                    {hiddenStatuses.map((status) => {
                      const colorStyle = getStatusColorStyle(status.color);
                      const isEditing = editingId === status.id;
                      return (
                        <li
                          key={status.id}
                          className="border-border bg-surface/60 rounded-lg border border-dashed px-3 py-2"
                        >
                          {isEditing ? (
                            <ColumnInlineEditor
                              editName={editName}
                              editColor={editColor}
                              isPending={isPending}
                              onNameChange={setEditName}
                              onColorChange={setEditColor}
                              onCancel={() => setEditingId(null)}
                              onSave={() => handleSaveEdit(status.id)}
                            />
                          ) : (
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5 opacity-80">
                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${colorStyle.dotClass}`} />
                                <span className="truncate text-sm">{status.name}</span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => startEditing(status)}
                                  disabled={isPending}
                                  aria-label={`Editar coluna ${status.name}`}
                                  className="text-muted hover:bg-accent hover:text-foreground rounded p-1.5"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </button>
                                <Button
                                  type="button"
                                  variant="secondary"
                                  disabled={isPending}
                                  onClick={() => handleToggleActive(status, true)}
                                  className="h-7 gap-1 px-2.5 text-xs"
                                >
                                  <RotateCcw className="h-3 w-3" />
                                  Restaurar
                                </Button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ColumnInlineEditor({
  editName,
  editColor,
  isPending,
  onNameChange,
  onColorChange,
  onCancel,
  onSave,
}: {
  editName: string;
  editColor: ServiceOrderStatusColor;
  isPending: boolean;
  onNameChange: (value: string) => void;
  onColorChange: (value: ServiceOrderStatusColor) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          value={editName}
          onChange={(e) => onNameChange(e.target.value)}
          maxLength={40}
          className="border-border bg-card text-foreground h-8 flex-1 rounded-md border px-2.5 text-sm outline-none"
        />
        <div className="flex items-center gap-1">
          {SERVICE_ORDER_STATUS_COLORS.map((colorKey) => {
            const entry = STATUS_COLOR_PALETTE[colorKey];
            return (
              <button
                key={colorKey}
                type="button"
                onClick={() => onColorChange(colorKey)}
                title={entry.label}
                aria-label={`Cor ${entry.label}`}
                className={`border-border flex h-6 w-6 items-center justify-center rounded-full border ${
                  editColor === colorKey ? "ring-primary ring-2" : "opacity-75"
                }`}
              >
                <span className={`h-3.5 w-3.5 rounded-full ${entry.dotClass}`} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} className="h-7 px-2.5 text-xs">
          Cancelar
        </Button>
        <Button
          type="button"
          disabled={isPending || editName.trim().length < 2}
          onClick={onSave}
          className="h-7 px-2.5 text-xs"
        >
          Salvar
        </Button>
      </div>
    </div>
  );
}

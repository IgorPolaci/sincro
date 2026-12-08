"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, Pencil, Plus, Power, Search } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import {
  archiveServiceCatalogItemAction,
  saveServiceCatalogItemAction,
  toggleServiceCatalogItemActiveAction,
  type ServiceCatalogRow,
} from "./catalog-actions";

type FormState = {
  id: string | null;
  name: string;
  description: string;
  price: string;
  warrantyDays: string;
  estimatedMinutes: string;
  position: string;
  active: boolean;
};

function emptyForm(nextPosition = 0): FormState {
  return {
    id: null,
    name: "",
    description: "",
    price: "",
    warrantyDays: "90",
    estimatedMinutes: "",
    position: String(nextPosition),
    active: true,
  };
}

export function ServiceCatalogManager({
  initialItems,
}: {
  initialItems: ServiceCatalogRow[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "INACTIVE">("ALL");
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<FormState>(() => emptyForm(0));
  const [archiveTarget, setArchiveTarget] = useState<ServiceCatalogRow | null>(null);
  const [error, setError] = useState<string>();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return initialItems.filter((item) => {
      if (statusFilter === "ACTIVE" && !item.active) return false;
      if (statusFilter === "INACTIVE" && item.active) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [initialItems, query, statusFilter]);

  function openCreate() {
    const maxPos = initialItems.reduce((max, item) => Math.max(max, item.position), 0);
    setForm(emptyForm(initialItems.length > 0 ? maxPos + 10 : 10));
    setError(undefined);
    setModalOpen(true);
  }

  function openEdit(item: ServiceCatalogRow) {
    setForm({
      id: item.id,
      name: item.name,
      description: item.description ?? "",
      price: item.price.toFixed(2),
      warrantyDays: String(item.warranty_days),
      estimatedMinutes: item.estimated_minutes ? String(item.estimated_minutes) : "",
      position: String(item.position),
      active: item.active,
    });
    setError(undefined);
    setModalOpen(true);
  }

  function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setError(undefined);
    startTransition(async () => {
      const normalizedPrice = form.price.trim().replace(",", ".");
      const result = await saveServiceCatalogItemAction({
        id: form.id,
        name: form.name,
        description: form.description,
        price: normalizedPrice === "" ? -1 : Number(normalizedPrice),
        warrantyDays: Number(form.warrantyDays || 0),
        estimatedMinutes: form.estimatedMinutes.trim() === "" ? null : Number(form.estimatedMinutes),
        position: Number(form.position || 0),
        active: form.active,
      });

      if (result.error) {
        setError(result.error);
        return;
      }

      setModalOpen(false);
      router.refresh();
    });
  }

  function handleToggleActive(item: ServiceCatalogRow) {
    setError(undefined);
    startTransition(async () => {
      const result = await toggleServiceCatalogItemActiveAction({
        id: item.id,
        active: !item.active,
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function handleConfirmArchive() {
    if (!archiveTarget) return;
    setError(undefined);
    startTransition(async () => {
      const result = await archiveServiceCatalogItemAction(archiveTarget.id);
      if (result.error) {
        setError(result.error);
        return;
      }
      setArchiveTarget(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2">
          <div className="relative min-w-64 flex-1 sm:max-w-sm">
            <Search className="text-muted pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2" />
            <Input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar serviço..."
              className="pl-9"
            />
          </div>
          <div className="bg-card border-border inline-flex rounded-lg border p-0.5 text-xs font-semibold">
            {(
              [
                ["ALL", "Todos"],
                ["ACTIVE", "Ativos"],
                ["INACTIVE", "Inativos"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={`rounded-md px-3 py-1.5 transition ${
                  statusFilter === value
                    ? "bg-primary text-white"
                    : "text-muted hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <Button type="button" onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Novo serviço
        </Button>
      </div>

      {error && !modalOpen && (
        <p role="alert" className="rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-400">
          {error}
        </p>
      )}

      <Card>
        {initialItems.length === 0 ? (
          <EmptyState
            title="Sem serviços cadastrados"
            description="Sem serviços cadastrados — o atendente continuará digitando manualmente."
          />
        ) : filtered.length === 0 ? (
          <div className="text-muted px-6 py-10 text-center text-sm">
            Nenhum serviço encontrado para o filtro aplicado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs font-semibold tracking-wide text-muted uppercase">
                <tr>
                  <th className="px-4 py-3">Ordem</th>
                  <th className="px-4 py-3">Serviço</th>
                  <th className="px-4 py-3 text-right">Valor</th>
                  <th className="px-4 py-3">Garantia</th>
                  <th className="px-4 py-3">Tempo est.</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-mono text-xs text-muted tabular-nums">
                      {item.position}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-foreground">{item.name}</p>
                      {item.description && (
                        <p className="text-muted mt-0.5 max-w-md truncate text-xs" title={item.description}>
                          {item.description}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums">
                      {formatCurrency(item.price)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">
                      {item.warranty_days > 0 ? `${item.warranty_days} dias` : "Sem garantia"}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-muted">
                      {item.estimated_minutes ? `${item.estimated_minutes} min` : "—"}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <Badge tone={item.active ? "success" : "neutral"}>
                        {item.active ? "Ativo" : "Inativo"}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          disabled={pending}
                          className="border-border inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-white/5"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleActive(item)}
                          disabled={pending}
                          className="border-border inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-white/5"
                        >
                          <Power className="h-3.5 w-3.5" />
                          {item.active ? "Desativar" : "Ativar"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setArchiveTarget(item)}
                          disabled={pending}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-xs font-medium text-red-400 hover:bg-red-500/20"
                        >
                          <Archive className="h-3.5 w-3.5" />
                          Arquivar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Modal Criar / Editar */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={form.id ? "Editar serviço" : "Novo serviço"}
        >
          <div className="bg-card border-border w-full max-w-lg rounded-2xl border p-6 shadow-2xl">
            <h2 className="text-foreground text-lg font-bold">
              {form.id ? "Editar serviço do catálogo" : "Novo serviço no catálogo"}
            </h2>
            <p className="text-muted mt-1 text-xs">
              Os valores servem de padrão ao lançar na O.S. e podem ser ajustados pelo atendente.
            </p>

            <form onSubmit={handleSave} className="mt-4 space-y-4">
              <label className="block text-sm font-medium">
                Nome do serviço
                <Input
                  className="mt-1.5"
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="Ex.: Troca de tela, Limpeza química, Formatação"
                />
              </label>

              <label className="block text-sm font-medium">
                Descrição padrão (opcional)
                <textarea
                  rows={2}
                  maxLength={500}
                  value={form.description}
                  onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Detalhes exibidos ou usados como referência na O.S."
                  className="mt-1.5 w-full rounded-lg border p-3 text-sm outline-none focus:border-primary"
                />
              </label>

              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm font-medium">
                  Valor padrão (R$)
                  <Input
                    className="mt-1.5"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={form.price}
                    onChange={(e) => setForm((prev) => ({ ...prev, price: e.target.value }))}
                    placeholder="0.00"
                  />
                </label>

                <label className="text-sm font-medium">
                  Garantia (dias)
                  <Input
                    className="mt-1.5"
                    type="number"
                    min="0"
                    max="3650"
                    step="1"
                    required
                    value={form.warrantyDays}
                    onChange={(e) => setForm((prev) => ({ ...prev, warrantyDays: e.target.value }))}
                  />
                </label>

                <label className="text-sm font-medium">
                  Tempo estimado (min, opcional)
                  <Input
                    className="mt-1.5"
                    type="number"
                    min="0"
                    max="1440"
                    step="1"
                    value={form.estimatedMinutes}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, estimatedMinutes: e.target.value }))
                    }
                    placeholder="Ex.: 60"
                  />
                </label>

                <label className="text-sm font-medium">
                  Posição (ordenação)
                  <Input
                    className="mt-1.5"
                    type="number"
                    min="0"
                    max="100000"
                    step="1"
                    value={form.position}
                    onChange={(e) => setForm((prev) => ({ ...prev, position: e.target.value }))}
                  />
                </label>
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={form.active}
                  onChange={(e) => setForm((prev) => ({ ...prev, active: e.target.checked }))}
                  className="accent-primary h-4 w-4 rounded"
                />
                <span>Serviço ativo para seleção nas O.S.</span>
              </label>

              {error && (
                <p role="alert" className="rounded-lg bg-red-500/10 p-2.5 text-xs text-red-400">
                  {error}
                </p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setModalOpen(false)}
                  disabled={pending}
                >
                  Cancelar
                </Button>
                <Button type="submit" disabled={pending}>
                  {pending ? "Salvando…" : "Salvar serviço"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Confirmação de arquivamento */}
      {archiveTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Arquivar serviço"
        >
          <div className="bg-card border-border w-full max-w-md rounded-2xl border p-6 shadow-2xl">
            <h2 className="text-foreground text-lg font-bold">Arquivar serviço</h2>
            <p className="text-muted mt-2 text-sm">
              Deseja arquivar <strong className="text-foreground">{archiveTarget.name}</strong>? Ele
              não aparecerá mais para novas O.S., mas os registros históricos em O.S. antigas serão
              preservados.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setArchiveTarget(null)}
                disabled={pending}
              >
                Cancelar
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={handleConfirmArchive}
                disabled={pending}
              >
                {pending ? "Arquivando…" : "Confirmar arquivamento"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

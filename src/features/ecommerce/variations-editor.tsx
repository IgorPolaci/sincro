"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export type LinkableProductOption = {
  id: string;
  name: string;
  sku: string;
  sale_price: number | string;
  stock: number | string;
};

export type VariationDraftRow = {
  key: string;
  id?: string | null;
  existingProductId?: string | null;
  attributeValue: string;
  sku: string;
  barcode: string;
  priceOverride: string;
  minimumStock: string;
  initialStock: string;
  allocatedStock: string;
  availableStock?: number;
  reservedStock?: number;
  active: boolean;
  isLockedSku?: boolean;
};

export function createEmptyVariationRow(): VariationDraftRow {
  return {
    key: crypto.randomUUID(),
    id: null,
    existingProductId: null,
    attributeValue: "",
    sku: "",
    barcode: "",
    priceOverride: "",
    minimumStock: "0",
    initialStock: "0",
    allocatedStock: "0",
    active: true,
  };
}

export function VariationsEditor({
  mode,
  attributeName,
  onAttributeNameChange,
  rows,
  onRowsChange,
  linkableProducts = [],
  canAddInitialStock = true,
  onRemoveSavedVariation,
  error,
}: {
  mode: "create" | "edit" | "convert";
  attributeName: string;
  onAttributeNameChange: (value: string) => void;
  rows: VariationDraftRow[];
  onRowsChange: (rows: VariationDraftRow[]) => void;
  linkableProducts?: LinkableProductOption[];
  canAddInitialStock?: boolean;
  onRemoveSavedVariation?: (variationId: string) => void;
  error?: string;
}) {
  const alreadyLinkedIds = new Set(rows.map((r) => r.existingProductId).filter(Boolean));

  function updateRow(index: number, patch: Partial<VariationDraftRow>) {
    onRowsChange(rows.map((row, idx) => (idx === index ? { ...row, ...patch } : row)));
  }

  function addRow() {
    onRowsChange([...rows, createEmptyVariationRow()]);
  }

  function removeDraftRow(index: number) {
    const target = rows[index];
    if (target?.id && onRemoveSavedVariation) {
      onRemoveSavedVariation(target.id);
      return;
    }
    onRowsChange(rows.filter((_, idx) => idx !== index));
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
        <label className="block text-sm font-medium">
          Nome do atributo da variação
          <Input
            name="variationAttributeName"
            value={attributeName}
            onChange={(e) => onAttributeNameChange(e.target.value)}
            maxLength={60}
            placeholder="Ex.: Sabor, Cor ou Tamanho"
            className="mt-2 bg-white"
          />
        </label>
        <Button type="button" variant="secondary" onClick={addRow}>
          <Plus className="h-4 w-4" />
          Adicionar variação
        </Button>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-white">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="border-b bg-slate-50 uppercase text-slate-500">
            <tr>
              <th className="px-3 py-2.5">Valor ({attributeName || "Atributo"})</th>
              <th className="px-3 py-2.5">Origem / SKU</th>
              <th className="px-3 py-2.5">Preço específico (opcional)</th>
              <th className="px-3 py-2.5">
                {mode === "convert"
                  ? "Saldo alocado"
                  : mode === "edit"
                    ? "Disponível / Entrada"
                    : "Estoque inicial"}
              </th>
              <th className="px-3 py-2.5">Mínimo</th>
              <th className="px-3 py-2.5">Status</th>
              <th className="px-3 py-2.5 text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row, index) => {
              const isSaved = Boolean(row.id);
              const isLinkedNew = Boolean(!isSaved && row.existingProductId);
              const availableCandidates = linkableProducts.filter(
                (p) => p.id === row.existingProductId || !alreadyLinkedIds.has(p.id),
              );

              return (
                <tr key={row.key} className="align-top">
                  <td className="p-2.5">
                    <Input
                      value={row.attributeValue}
                      onChange={(e) => updateRow(index, { attributeValue: e.target.value })}
                      placeholder="Ex.: Laranja"
                      className="h-9 text-xs"
                    />
                  </td>
                  <td className="space-y-1.5 p-2.5">
                    {!isSaved && availableCandidates.length > 0 && (
                      <select
                        aria-label={`Vincular SKU existente na linha ${index + 1}`}
                        value={row.existingProductId ?? ""}
                        onChange={(e) => {
                          const prodId = e.target.value || null;
                          const matched = linkableProducts.find((p) => p.id === prodId);
                          updateRow(index, {
                            existingProductId: prodId,
                            sku: matched ? matched.sku : row.sku,
                            attributeValue: row.attributeValue || (matched ? matched.name : ""),
                          });
                        }}
                        className="h-8 w-full rounded-md border bg-slate-50 px-2 text-xs"
                      >
                        <option value="">Novo SKU da variação</option>
                        {availableCandidates.map((p) => (
                          <option key={p.id} value={p.id}>
                            Vincular SKU: {p.sku} · {p.name} (estoque {Number(p.stock)})
                          </option>
                        ))}
                      </select>
                    )}
                    <Input
                      value={row.sku}
                      disabled={isLinkedNew}
                      onChange={(e) => updateRow(index, { sku: e.target.value })}
                      placeholder="Ex.: SUCO-500-LAR"
                      className="h-9 text-xs"
                    />
                  </td>
                  <td className="p-2.5">
                    <Input
                      type="number"
                      step="0.01"
                      min="0"
                      value={row.priceOverride}
                      onChange={(e) => updateRow(index, { priceOverride: e.target.value })}
                      placeholder="Herdar do principal"
                      className="h-9 text-xs"
                    />
                  </td>
                  <td className="p-2.5">
                    {mode === "convert" ? (
                      <Input
                        type="number"
                        step="0.001"
                        min="0"
                        value={row.allocatedStock}
                        onChange={(e) => updateRow(index, { allocatedStock: e.target.value })}
                        className="h-9 text-xs"
                      />
                    ) : isSaved ? (
                      <div className="pt-1.5 text-xs">
                        <p className="font-semibold text-slate-900">
                          {row.availableStock ?? 0} disponíveis
                        </p>
                        {(row.reservedStock ?? 0) > 0 && (
                          <p className="text-amber-700">{row.reservedStock} reservados</p>
                        )}
                      </div>
                    ) : canAddInitialStock ? (
                      <Input
                        type="number"
                        step="0.001"
                        min="0"
                        value={row.initialStock}
                        onChange={(e) => updateRow(index, { initialStock: e.target.value })}
                        className="h-9 text-xs"
                      />
                    ) : (
                      <span className="text-muted block pt-2">0</span>
                    )}
                  </td>
                  <td className="p-2.5">
                    <Input
                      type="number"
                      step="0.001"
                      min="0"
                      value={row.minimumStock}
                      onChange={(e) => updateRow(index, { minimumStock: e.target.value })}
                      className="h-9 w-20 text-xs"
                    />
                  </td>
                  <td className="p-2.5">
                    <label className="flex items-center gap-1.5 pt-2 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={row.active}
                        onChange={(e) => updateRow(index, { active: e.target.checked })}
                        className="h-4 w-4"
                      />
                      <span>{row.active ? "Ativa" : "Inativa"}</span>
                    </label>
                  </td>
                  <td className="p-2.5 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      className="h-8 px-2 text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => removeDraftRow(index)}
                      disabled={rows.length <= 1 && !isSaved}
                      title={isSaved ? "Excluir variação com controle de estoque" : "Remover linha"}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}

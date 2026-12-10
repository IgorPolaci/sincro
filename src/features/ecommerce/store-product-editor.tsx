"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Repeat, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";
import { ProductDeleteDialog } from "@/features/products/product-delete-dialog";
import {
  convertProductToVariations,
  deleteEcommerceOption,
  deleteOptionGroup,
  updateEcommerceOption,
  updateOptionGroup,
  updateStoreProduct,
} from "./actions";
import {
  createEmptyVariationRow,
  VariationsEditor,
  type LinkableProductOption,
  type VariationDraftRow,
} from "./variations-editor";
import { EntityToggle, OptionForm, OptionGroupForm } from "./management-forms";

export type SavedVariationItem = {
  id: string;
  product_id: string;
  attribute_value: string;
  sku: string;
  barcode: string | null;
  price_override: number | string | null;
  minimum_stock: number | string;
  physical_stock: number;
  reserved_stock: number;
  available_stock: number;
  active: boolean;
};

export function StoreProductInternalForm({
  product,
  hasVariations,
  variationAttributeName,
  savedVariations,
  linkableProducts,
  canAddInitialStock = true,
  physicalStock = 0,
}: {
  product: {
    id: string;
    name: string;
    sku: string;
    barcode: string | null;
    location: string | null;
    minimum_stock: number | string;
    unit: string;
    cost_price: number | string;
    sale_price: number | string;
    is_accessory: boolean;
    description: string | null;
    category_id: string | null;
  };
  hasVariations: boolean;
  variationAttributeName: string | null;
  savedVariations: SavedVariationItem[];
  linkableProducts: LinkableProductOption[];
  canAddInitialStock?: boolean;
  physicalStock?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(product.name);
  const [sku, setSku] = useState(product.sku);
  const [barcode, setBarcode] = useState(product.barcode ?? "");
  const [unit, setUnit] = useState(product.unit);
  const [salePrice, setSalePrice] = useState(String(product.sale_price ?? 0));
  const [costPrice, setCostPrice] = useState(String(product.cost_price ?? 0));
  const [minimumStock, setMinimumStock] = useState(String(product.minimum_stock ?? 0));
  const [location, setLocation] = useState(product.location ?? "");
  const [isAccessory, setIsAccessory] = useState(Boolean(product.is_accessory));
  const [internalDescription, setInternalDescription] = useState(product.description ?? "");
  const [attrName, setAttrName] = useState(variationAttributeName ?? "Sabor");
  const [variationRows, setVariationRows] = useState<VariationDraftRow[]>(() =>
    savedVariations.map((v) => ({
      key: v.id,
      id: v.id,
      existingProductId: v.product_id,
      attributeValue: v.attribute_value,
      sku: v.sku,
      barcode: v.barcode ?? "",
      priceOverride: v.price_override === null || v.price_override === undefined ? "" : String(v.price_override),
      minimumStock: String(v.minimum_stock ?? 0),
      initialStock: "0",
      allocatedStock: "0",
      availableStock: v.available_stock,
      reservedStock: v.reserved_stock,
      active: v.active,
    })),
  );
  const [deletingVariationId, setDeletingVariationId] = useState<string | null>(null);
  const [convertOpen, setConvertOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [success, setSuccess] = useState<string>();

  const derivedTotalAvailable = savedVariations
    .filter((v) => v.active)
    .reduce((sum, v) => sum + Math.max(0, v.available_stock), 0);

  function saveInternal(event: React.FormEvent) {
    event.preventDefault();
    setError(undefined);
    setSuccess(undefined);

    startTransition(async () => {
      const res = await updateStoreProduct({
        productId: product.id,
        name,
        sku,
        barcode,
        unit,
        salePrice,
        costPrice,
        minimumStock,
        location,
        isAccessory,
        internalDescription,
        categoryId: product.category_id ?? "",
        hasVariations,
        variationAttributeName: hasVariations ? attrName : "",
        ...(hasVariations
          ? {
              variations: variationRows.map((row) => ({
                id: row.id || undefined,
                existingProductId: !row.id && row.existingProductId ? row.existingProductId : undefined,
                attributeValue: row.attributeValue,
                sku: row.sku,
                barcode: row.barcode || undefined,
                priceOverride: row.priceOverride === "" ? null : row.priceOverride,
                minimumStock: row.minimumStock || "0",
                initialStock: !row.id && canAddInitialStock ? row.initialStock || "0" : "0",
                active: row.active,
              })),
            }
          : {}),
      });

      if (res.error) {
        setError(res.error);
        return;
      }
      setSuccess(res.success ?? "Cadastro atualizado.");
      router.refresh();
    });
  }

  return (
    <div className="space-y-6">
      <form onSubmit={saveInternal} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium">
            Nome interno
            <Input value={name} onChange={(e) => setName(e.target.value)} required className="mt-2" />
          </label>
          <label className="block text-sm font-medium">
            SKU principal
            <Input value={sku} onChange={(e) => setSku(e.target.value)} required className="mt-2" />
          </label>
          <label className="block text-sm font-medium">
            Código de barras
            <Input value={barcode} onChange={(e) => setBarcode(e.target.value)} maxLength={80} className="mt-2" />
          </label>
          <label className="block text-sm font-medium">
            Unidade de medida
            <Input value={unit} onChange={(e) => setUnit(e.target.value)} maxLength={10} required className="mt-2" />
          </label>
          <label className="block text-sm font-medium">
            Preço balcão / PDV
            <Input
              type="number"
              step="0.01"
              value={salePrice}
              onChange={(e) => setSalePrice(e.target.value)}
              required
              className="mt-2"
            />
          </label>
          <label className="block text-sm font-medium">
            Preço de custo
            <Input
              type="number"
              step="0.01"
              value={costPrice}
              onChange={(e) => setCostPrice(e.target.value)}
              required
              className="mt-2"
            />
          </label>
          <label className="block text-sm font-medium">
            Estoque mínimo
            <Input
              type="number"
              step="0.001"
              value={minimumStock}
              onChange={(e) => setMinimumStock(e.target.value)}
              required
              className="mt-2"
            />
          </label>
          <label className="block text-sm font-medium">
            Localização
            <Input value={location} onChange={(e) => setLocation(e.target.value)} maxLength={80} className="mt-2" />
          </label>
        </div>

        <label className="flex items-center gap-3 rounded-lg border bg-slate-50 px-4 py-3 text-sm font-medium">
          <input
            type="checkbox"
            checked={isAccessory}
            onChange={(e) => setIsAccessory(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300"
          />
          <span>Classificar como acessório no catálogo</span>
        </label>

        <label className="block text-sm font-medium">
          Descrição interna do produto
          <textarea
            value={internalDescription}
            onChange={(e) => setInternalDescription(e.target.value)}
            maxLength={2000}
            className="mt-2 min-h-24 w-full rounded-lg border p-3 text-sm"
          />
        </label>

        {hasVariations && (
          <div className="space-y-3 rounded-xl border bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-semibold text-slate-900">Variações do produto</h3>
                <p className="text-muted text-xs">
                  Saldo total derivado das variações ativas: <strong>{derivedTotalAvailable}</strong> {product.unit}
                </p>
              </div>
            </div>
            <VariationsEditor
              mode="edit"
              attributeName={attrName}
              onAttributeNameChange={setAttrName}
              rows={variationRows}
              onRowsChange={setVariationRows}
              linkableProducts={linkableProducts}
              canAddInitialStock={canAddInitialStock}
              onRemoveSavedVariation={(variationId) => setDeletingVariationId(variationId)}
            />
          </div>
        )}

        {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {success && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{success}</p>}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {!hasVariations ? (
            <Button type="button" variant="secondary" onClick={() => setConvertOpen(true)}>
              <Repeat className="h-4 w-4" />
              Converter em variações
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Salvar dados internos e variações"}
          </Button>
        </div>
      </form>

      {convertOpen && (
        <ConvertToVariationsModal
          productId={product.id}
          productName={product.name}
          currentStock={physicalStock}
          unit={product.unit}
          linkableProducts={linkableProducts}
          onClose={() => setConvertOpen(false)}
        />
      )}

      {deletingVariationId && (
        <ProductDeleteDialog
          productId={product.id}
          variationId={deletingVariationId}
          onClose={() => {
            setDeletingVariationId(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

function ConvertToVariationsModal({
  productId,
  productName,
  currentStock,
  unit,
  linkableProducts,
  onClose,
}: {
  productId: string;
  productName: string;
  currentStock: number;
  unit: string;
  linkableProducts: LinkableProductOption[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [attrName, setAttrName] = useState("Sabor");
  const [rows, setRows] = useState<VariationDraftRow[]>([
    { ...createEmptyVariationRow(), allocatedStock: String(currentStock) },
    createEmptyVariationRow(),
  ]);
  const [error, setError] = useState<string>();

  const allocatedSum = rows.reduce((sum, row) => sum + (Number(row.allocatedStock) || 0), 0);
  const diff = Math.round((currentStock - allocatedSum) * 1000) / 1000;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    if (Math.abs(diff) > 0.0001) {
      setError(`A soma distribuída (${allocatedSum}) precisa ser exatamente igual ao estoque atual (${currentStock}).`);
      return;
    }

    startTransition(async () => {
      const res = await convertProductToVariations({
        productId,
        variationAttributeName: attrName,
        variations: rows.map((row) => ({
          existingProductId: row.existingProductId || undefined,
          attributeValue: row.attributeValue,
          sku: row.sku,
          barcode: row.barcode || undefined,
          priceOverride: row.priceOverride === "" ? null : row.priceOverride,
          minimumStock: row.minimumStock || "0",
          initialStock: "0",
          allocatedStock: row.allocatedStock || "0",
          active: row.active,
        })),
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      onClose();
      router.refresh();
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Converter cadastro simples em variações"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !pending) onClose();
      }}
    >
      <form onSubmit={submit} className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b pb-4">
          <div>
            <h2 className="text-lg font-bold">Converter em produto com variações</h2>
            <p className="text-muted mt-1 text-xs">
              {productName} · estoque físico atual a distribuir: <strong>{currentStock} {unit}</strong>. Grupos de
              complementos serão preservados intactos.
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={pending} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-slate-50 px-4 py-3 text-xs">
            <span>Estoque atual do cadastro simples: <strong>{currentStock}</strong></span>
            <span className={Math.abs(diff) < 0.001 ? "font-semibold text-emerald-700" : "font-semibold text-amber-700"}>
              Distribuído: {allocatedSum} · Restante a alocar: {diff}
            </span>
          </div>

          <VariationsEditor
            mode="convert"
            attributeName={attrName}
            onAttributeNameChange={setAttrName}
            rows={rows}
            onRowsChange={setRows}
            linkableProducts={linkableProducts}
          />

          {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        </div>

        <div className="mt-6 flex justify-end gap-2 border-t pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" disabled={pending || Math.abs(diff) > 0.0001}>
            {pending ? "Convertendo…" : "Confirmar conversão e distribuir estoque"}
          </Button>
        </div>
      </form>
    </div>
  );
}

type ComplementOption = { id: string; name: string; price_delta: number | string; active: boolean };
type ComplementGroup = {
  id: string;
  name: string;
  minimum_selections: number;
  maximum_selections: number;
  active: boolean;
  ecommerce_options: ComplementOption[];
};

export function ComplementsManager({
  listingId,
  groups,
}: {
  listingId: string;
  groups: ComplementGroup[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editingGroup, setEditingGroup] = useState<ComplementGroup | null>(null);
  const [editingOption, setEditingOption] = useState<ComplementOption | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<
    { kind: "GROUP"; id: string; name: string } | { kind: "OPTION"; id: string; name: string } | null
  >(null);
  const [feedback, setFeedback] = useState<{ error?: string; success?: string }>({});

  function saveGroupEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingGroup) return;
    const fd = new FormData(e.currentTarget);
    setFeedback({});
    startTransition(async () => {
      const res = await updateOptionGroup({
        groupId: editingGroup.id,
        name: fd.get("name"),
        minimumSelections: fd.get("minimumSelections"),
        maximumSelections: fd.get("maximumSelections"),
        active: fd.get("active") === "on",
      });
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setEditingGroup(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  function saveOptionEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingOption) return;
    const fd = new FormData(e.currentTarget);
    setFeedback({});
    startTransition(async () => {
      const res = await updateEcommerceOption({
        optionId: editingOption.id,
        name: fd.get("name"),
        priceDelta: fd.get("priceDelta"),
        active: fd.get("active") === "on",
      });
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setEditingOption(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  function runDelete() {
    if (!confirmDelete) return;
    setFeedback({});
    startTransition(async () => {
      const res =
        confirmDelete.kind === "GROUP"
          ? await deleteOptionGroup(confirmDelete.id, listingId)
          : await deleteEcommerceOption(confirmDelete.id, listingId);
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setConfirmDelete(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  return (
    <div className="space-y-4">
      {feedback.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{feedback.error}</p>}
      {feedback.success && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{feedback.success}</p>}

      {groups.map((group) => (
        <div key={group.id} className={`rounded-xl border p-4 ${group.active ? "" : "opacity-60"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-semibold">{group.name}</p>
              <p className="text-muted text-xs">
                Escolhas: {group.minimum_selections} a {group.maximum_selections}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                variant="ghost"
                className="h-8 px-2 text-xs"
                onClick={() => {
                  setFeedback({});
                  setEditingGroup(group);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Editar
              </Button>
              <EntityToggle id={group.id} entity="GROUP" active={group.active} />
              <Button
                type="button"
                variant="ghost"
                className="h-8 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={() => {
                  setFeedback({});
                  setConfirmDelete({ kind: "GROUP", id: group.id, name: group.name });
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir
              </Button>
            </div>
          </div>

          <div className="my-4 divide-y">
            {group.ecommerce_options.map((option) => (
              <div key={option.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 text-sm ${option.active ? "" : "opacity-60"}`}>
                <span>
                  {option.name}{" "}
                  {Number(option.price_delta) !== 0 && (
                    <span className="text-muted">
                      ({Number(option.price_delta) > 0 ? "+ " : ""}
                      {formatCurrency(option.price_delta)})
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-8 px-2 text-xs"
                    onClick={() => {
                      setFeedback({});
                      setEditingOption(option);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Editar
                  </Button>
                  <EntityToggle id={option.id} entity="OPTION" active={option.active} />
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-8 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => {
                      setFeedback({});
                      setConfirmDelete({ kind: "OPTION", id: option.id, name: option.name });
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Excluir
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <OptionForm groupId={group.id} />
        </div>
      ))}

      <div className="border-t pt-5">
        <OptionGroupForm listingId={listingId} />
      </div>

      {editingGroup && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={saveGroupEdit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold">Editar grupo de complementos</h3>
            <label className="block text-sm font-medium">
              Nome do grupo
              <Input name="name" defaultValue={editingGroup.name} required maxLength={80} className="mt-2" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm font-medium">
                Mínimo
                <Input
                  name="minimumSelections"
                  type="number"
                  min={0}
                  max={20}
                  defaultValue={editingGroup.minimum_selections}
                  required
                  className="mt-2"
                />
              </label>
              <label className="block text-sm font-medium">
                Máximo
                <Input
                  name="maximumSelections"
                  type="number"
                  min={1}
                  max={20}
                  defaultValue={editingGroup.maximum_selections}
                  required
                  className="mt-2"
                />
              </label>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input name="active" type="checkbox" defaultChecked={editingGroup.active} className="h-4 w-4" />
              <span>Grupo ativo</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditingGroup(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar grupo"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {editingOption && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={saveOptionEdit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold">Editar opção de complemento</h3>
            <label className="block text-sm font-medium">
              Nome da opção
              <Input name="name" defaultValue={editingOption.name} required maxLength={80} className="mt-2" />
            </label>
            <label className="block text-sm font-medium">
              Adicional de preço
              <Input
                name="priceDelta"
                type="number"
                step="0.01"
                defaultValue={editingOption.price_delta}
                required
                className="mt-2"
              />
            </label>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input name="active" type="checkbox" defaultChecked={editingOption.active} className="h-4 w-4" />
              <span>Opção ativa</span>
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditingOption(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar opção"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {confirmDelete && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">
              Excluir {confirmDelete.kind === "GROUP" ? "grupo de complementos" : "opção de complemento"}
            </h3>
            <p className="text-sm text-slate-600">
              Tem certeza de que deseja excluir <strong>{confirmDelete.name}</strong>? Pedidos anteriores mantêm os
              valores registrados no histórico.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setConfirmDelete(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="button" variant="danger" onClick={runDelete} disabled={pending}>
                {pending ? "Excluindo…" : "Confirmar exclusão"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

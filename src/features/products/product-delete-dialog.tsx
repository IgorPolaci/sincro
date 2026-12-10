"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  deleteProductControlled,
  getProductDeletionImpact,
  type ProductDeletionImpact,
} from "./actions";

export function ProductDeleteButton({
  productId,
  variationId,
  label = "Excluir",
  variant = "ghost",
  sizeClassName = "h-8 px-2.5 text-xs text-red-600 hover:bg-red-50 hover:text-red-700",
  redirectToOnSuccess,
}: {
  productId: string;
  variationId?: string | null;
  label?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  sizeClassName?: string;
  redirectToOnSuccess?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        type="button"
        variant={variant}
        className={sizeClassName}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          setOpen(true);
        }}
      >
        <Trash2 className="h-3.5 w-3.5" />
        {label}
      </Button>
      {open && (
        <ProductDeleteDialog
          productId={productId}
          variationId={variationId}
          redirectToOnSuccess={redirectToOnSuccess}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

export function ProductDeleteDialog({
  productId,
  variationId = null,
  redirectToOnSuccess,
  onClose,
}: {
  productId: string;
  variationId?: string | null;
  redirectToOnSuccess?: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [pending, startTransition] = useTransition();
  const [impact, setImpact] = useState<ProductDeletionImpact | null>(null);
  const [error, setError] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmStockWriteoff, setConfirmStockWriteoff] = useState(false);
  const [reason, setReason] = useState("");
  const requestIdRef = useRef<string>(crypto.randomUUID());

  async function reloadImpact() {
    setLoading(true);
    setError(undefined);
    setConfirmDelete(false);
    setConfirmStockWriteoff(false);
    requestIdRef.current = crypto.randomUUID();
    const res = await getProductDeletionImpact(productId, variationId);
    if (res.error || !res.impact) {
      setError(res.error ?? "Não foi possível consultar o impacto da exclusão.");
      setImpact(null);
    } else {
      setImpact(res.impact);
    }
    setLoading(false);
  }

  useEffect(() => {
    let active = true;
    requestIdRef.current = crypto.randomUUID();
    void getProductDeletionImpact(productId, variationId).then((res) => {
      if (!active) return;
      if (res.error || !res.impact) {
        setError(res.error ?? "Não foi possível consultar o impacto da exclusão.");
        setImpact(null);
      } else {
        setError(undefined);
        setImpact(res.impact);
      }
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [productId, variationId]);

  const hasStock = (impact?.total_physical_stock ?? 0) > 0;
  const canConfirm =
    Boolean(impact?.can_delete) &&
    confirmDelete &&
    (!hasStock || confirmStockWriteoff) &&
    !pending &&
    !loading;

  const isVariationTarget = Boolean(variationId);
  const confirmDeleteLabel = isVariationTarget
    ? `Confirmo a exclusão da variação ${impact?.target_label ?? ""} e do seu registro operacional`
    : impact?.is_variable
      ? "Confirmo a exclusão do produto e das variações listadas"
      : "Confirmo a exclusão do produto listado";

  function handleConfirm() {
    if (!impact || !canConfirm) return;
    setError(undefined);
    startTransition(async () => {
      const res = await deleteProductControlled({
        productId: impact.product_id,
        variationId: impact.variation_id,
        confirmDelete,
        confirmStockWriteoff: hasStock ? confirmStockWriteoff : false,
        expectedStockTotal: impact.total_physical_stock,
        expectedImpactSignature: impact.impact_signature,
        reason: reason.trim() || undefined,
        clientRequestId: requestIdRef.current,
      });

      if (res.error) {
        if (res.concurrencyConflict) {
          await reloadImpact();
        }
        setError(res.error);
        return;
      }

      onClose();
      if (redirectToOnSuccess && !isVariationTarget) {
        router.push(redirectToOnSuccess);
      }
      router.refresh();
    });
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Excluir produto com controle de estoque"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4 border-b pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {isVariationTarget ? "Excluir variação" : "Excluir produto"}
            </h2>
            <p className="text-muted mt-1 text-xs">
              Exclusão lógica auditada com verificação real de reservas e baixa controlada de estoque.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label="Fechar janela"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {loading ? (
            <p className="text-muted text-sm">Verificando impacto real no estoque e nos anúncios…</p>
          ) : !impact ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error ?? "Não foi possível carregar os dados deste cadastro."}
            </div>
          ) : (
            <>
              <div className="rounded-xl border bg-slate-50 p-4 text-sm">
                <p className="font-semibold text-slate-900">
                  {impact.product_name}
                  {isVariationTarget && impact.target_label ? ` — ${impact.target_label}` : ""}
                </p>
                <p className="text-muted mt-1 text-xs">
                  {impact.is_variable ? "Produto com variações" : "Produto simples"} ·{" "}
                  {impact.is_published ? "Publicado no site" : "Despublicado / rascunho"}
                </p>
              </div>

              {impact.block_reasons.length > 0 && (
                <div className="space-y-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
                  <div className="flex items-center gap-2 font-semibold">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>Exclusão bloqueada</span>
                  </div>
                  <ul className="list-disc space-y-1 pl-5 text-xs">
                    {impact.block_reasons.map((msg) => (
                      <li key={msg}>{msg}</li>
                    ))}
                  </ul>
                  {impact.is_published && impact.listing_id && (
                    <div className="pt-2">
                      <Link
                        href={`/ecommerce/produtos/${impact.listing_id}`}
                        onClick={onClose}
                        className="inline-flex h-8 items-center rounded-lg bg-white px-3 text-xs font-semibold text-red-700 shadow-sm ring-1 ring-red-200 hover:bg-red-50"
                      >
                        Ir para edição e despublicar
                      </Link>
                    </div>
                  )}
                </div>
              )}

              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  SKUs e saldos afetados ({impact.skus.length})
                </p>
                <div className="divide-y rounded-xl border text-xs">
                  {impact.skus.map((sku) => (
                    <div key={`${sku.product_id}-${sku.variation_id ?? "base"}`} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {sku.attribute_value ? `${sku.attribute_value} · ` : ""}
                          SKU {sku.sku}
                          {!sku.variation_active && " (Inativa)"}
                        </p>
                        {sku.is_shared_link && (
                          <p className="text-amber-700">
                            SKU vinculado a outro cadastro ativo — será apenas desvinculado sem baixa de estoque.
                          </p>
                        )}
                        {sku.is_parent_container && (
                          <p className="text-muted">Cadastro agrupador principal (sem saldo próprio).</p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-slate-900">Físico: {sku.physical_stock}</p>
                        {sku.reserved_stock > 0 && (
                          <p className="text-red-600">Reservado: {sku.reserved_stock}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {impact.can_delete && (
                <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm">
                  <label className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={confirmDelete}
                      onChange={(e) => setConfirmDelete(e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-slate-300"
                    />
                    <span className="font-medium text-slate-900">{confirmDeleteLabel}</span>
                  </label>

                  {hasStock && (
                    <label className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={confirmStockWriteoff}
                        onChange={(e) => setConfirmStockWriteoff(e.target.checked)}
                        className="mt-1 h-4 w-4 rounded border-slate-300"
                      />
                      <span className="font-medium text-slate-900">
                        Autorizo a baixa de {impact.total_physical_stock} do estoque indicado
                      </span>
                    </label>
                  )}

                  <label className="block pt-1 text-xs font-medium text-slate-700">
                    Motivo (opcional)
                    <Input
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      maxLength={300}
                      placeholder="Ex.: Item descontinuado do cardápio"
                      className="mt-1 bg-white"
                    />
                  </label>
                </div>
              )}

              {error && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">
                  {error}
                </p>
              )}
            </>
          )}
        </div>

        <div className="mt-6 flex flex-wrap justify-end gap-2 border-t pt-4">
          <Button type="button" variant="secondary" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          {impact?.can_delete && (
            <Button type="button" variant="danger" disabled={!canConfirm} onClick={handleConfirm}>
              {pending
                ? "Excluindo…"
                : hasStock
                  ? "Excluir e baixar estoque"
                  : "Confirmar exclusão"}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

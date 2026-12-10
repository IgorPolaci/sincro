"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deleteEcommerceCategory, updateEcommerceCategory } from "./actions";

export type CategoryListItem = {
  id: string;
  name: string;
  description: string | null;
  productCount: number;
};

export function CategoryManager({ categories }: { categories: CategoryListItem[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState<CategoryListItem | null>(null);
  const [deleting, setDeleting] = useState<CategoryListItem | null>(null);
  const [deleteMode, setDeleteMode] = useState<"REASSIGN" | "UNLINK">("UNLINK");
  const [reassignId, setReassignId] = useState("");
  const [feedback, setFeedback] = useState<{ error?: string; success?: string }>({});

  function submitEdit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const fd = new FormData(e.currentTarget);
    setFeedback({});
    startTransition(async () => {
      const res = await updateEcommerceCategory({
        categoryId: editing.id,
        name: fd.get("name"),
        description: fd.get("description"),
      });
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setEditing(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  function submitDelete() {
    if (!deleting) return;
    setFeedback({});
    startTransition(async () => {
      const res = await deleteEcommerceCategory({
        categoryId: deleting.id,
        mode: deleteMode,
        reassignCategoryId: deleteMode === "REASSIGN" ? reassignId : "",
      });
      if (res.error) {
        setFeedback({ error: res.error });
        return;
      }
      setDeleting(null);
      setFeedback({ success: res.success });
      router.refresh();
    });
  }

  const otherCategories = deleting ? categories.filter((c) => c.id !== deleting.id) : [];

  return (
    <div className="space-y-4">
      {feedback.error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{feedback.error}</p>}
      {feedback.success && <p className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-700">{feedback.success}</p>}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {categories.map((category) => (
          <div key={category.id} className="flex flex-col justify-between gap-3 rounded-lg border bg-slate-50 p-4">
            <div>
              <div className="flex items-start justify-between gap-2">
                <p className="font-medium text-slate-900">{category.name}</p>
                <span className="text-muted shrink-0 text-[11px]">{category.productCount} prod.</span>
              </div>
              <p className="text-muted mt-1 line-clamp-2 text-xs">{category.description || "Sem descrição"}</p>
            </div>
            <div className="flex items-center justify-end gap-1 border-t pt-2">
              <Button
                type="button"
                variant="ghost"
                className="h-8 px-2 text-xs"
                onClick={() => {
                  setFeedback({});
                  setEditing(category);
                }}
              >
                <Pencil className="h-3.5 w-3.5" />
                Editar
              </Button>
              <Button
                type="button"
                variant="ghost"
                className="h-8 px-2 text-xs text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={() => {
                  setFeedback({});
                  const others = categories.filter((c) => c.id !== category.id);
                  setDeleteMode(category.productCount > 0 && others.length > 0 ? "REASSIGN" : "UNLINK");
                  setReassignId(others[0]?.id ?? "");
                  setDeleting(category);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir
              </Button>
            </div>
          </div>
        ))}
      </div>

      {editing && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={submitEdit} className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold">Editar categoria</h3>
            <label className="block text-sm font-medium">
              Nome da categoria
              <Input name="name" defaultValue={editing.name} required maxLength={100} className="mt-2" />
            </label>
            <label className="block text-sm font-medium">
              Descrição
              <textarea
                name="description"
                defaultValue={editing.description ?? ""}
                maxLength={500}
                className="mt-2 min-h-20 w-full rounded-lg border p-3 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pending}>
                {pending ? "Salvando…" : "Salvar categoria"}
              </Button>
            </div>
          </form>
        </div>
      )}

      {deleting && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-slate-900">Excluir categoria</h3>
            <p className="text-sm text-slate-600">
              Você está prestes a excluir a categoria <strong>{deleting.name}</strong>.{" "}
              {deleting.productCount > 0
                ? `Há ${deleting.productCount} cadastro(s) vinculados a esta categoria. Escolha como preservar os produtos:`
                : "Nenhum produto está vinculado no momento."}
            </p>

            {deleting.productCount > 0 && (
              <div className="space-y-3 rounded-xl border bg-slate-50 p-3 text-sm">
                {otherCategories.length > 0 && (
                  <label className="block space-y-2">
                    <span className="flex items-center gap-2 font-medium">
                      <input
                        type="radio"
                        name="catDeleteMode"
                        checked={deleteMode === "REASSIGN"}
                        onChange={() => setDeleteMode("REASSIGN")}
                      />
                      Reatribuir produtos para outra categoria
                    </span>
                    {deleteMode === "REASSIGN" && (
                      <select
                        value={reassignId}
                        onChange={(e) => setReassignId(e.target.value)}
                        className="h-9 w-full rounded-lg border bg-white px-3 text-xs"
                      >
                        {otherCategories.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </label>
                )}

                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="radio"
                    name="catDeleteMode"
                    checked={deleteMode === "UNLINK"}
                    onChange={() => setDeleteMode("UNLINK")}
                  />
                  Desvincular categoria dos produtos (ficarão sem categoria)
                </label>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setDeleting(null)} disabled={pending}>
                Cancelar
              </Button>
              <Button
                type="button"
                variant="danger"
                onClick={submitDelete}
                disabled={pending || (deleteMode === "REASSIGN" && !reassignId)}
              >
                {pending ? "Excluindo…" : "Confirmar exclusão"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

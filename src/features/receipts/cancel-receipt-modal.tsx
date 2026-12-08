"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cancelReceiptAction } from "./actions";

export function CancelReceiptModal({
  receiptId,
  receiptNumber,
  triggerClassName,
  label = "Cancelar",
}: {
  receiptId: string;
  receiptNumber: string;
  triggerClassName?: string;
  label?: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();

  function handleConfirm(event: React.FormEvent) {
    event.preventDefault();
    setError(undefined);
    start(async () => {
      const result = await cancelReceiptAction({ id: receiptId, reason });
      if (result.error) {
        setError(result.error);
        return;
      }
      setOpen(false);
      setReason("");
      router.refresh();
    });
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          triggerClassName ??
          "inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-400 transition hover:bg-red-500/20"
        }
      >
        <XCircle className="h-3.5 w-3.5" />
        {label}
      </button>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label={`Cancelar recibo ${receiptNumber}`}
        >
          <div className="bg-card border-border w-full max-w-md rounded-2xl border p-6 shadow-2xl">
            <h2 className="text-foreground text-lg font-bold">Cancelar recibo {receiptNumber}</h2>
            <p className="text-muted mt-1 text-sm">
              O recibo permanecerá no histórico marcado como cancelado e não poderá ser reativado.
            </p>
            <form onSubmit={handleConfirm} className="mt-4 space-y-4">
              <label className="block text-sm font-medium">
                Motivo do cancelamento
                <textarea
                  required
                  minLength={5}
                  maxLength={500}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ex.: Erro no valor ou troca de aparelho..."
                  className="mt-2 min-h-24 w-full rounded-lg border p-3 text-sm outline-none focus:border-primary"
                />
              </label>
              {error && <p className="rounded-lg bg-red-500/10 p-2.5 text-xs text-red-400">{error}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
                  Voltar
                </Button>
                <Button type="submit" variant="danger" disabled={pending || reason.trim().length < 5}>
                  {pending ? "Cancelando…" : "Confirmar cancelamento"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}

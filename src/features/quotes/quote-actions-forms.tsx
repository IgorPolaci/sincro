"use client";

import { useActionState } from "react";
import { convertQuote, setQuoteStatus } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function QuoteStatusForm({ quoteId, status }: { quoteId: string; status: string }) {
  const [state, action, pending] = useActionState(setQuoteStatus, {});
  const options =
    status === "DRAFT"
      ? [
        ["SENT", "Marcar enviado"],
        ["APPROVED", "Aprovar"],
        ["REJECTED", "Rejeitar"],
        ["CANCELLED", "Cancelar"],
      ]
      : [
        ["APPROVED", "Aprovar"],
        ["REJECTED", "Rejeitar"],
        ["EXPIRED", "Expirar"],
        ["CANCELLED", "Cancelar"],
      ];
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="quoteId" value={quoteId} />
      <select name="status" className="h-10 w-full rounded-lg border bg-white px-3">
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
      <Feedback state={state} />
      <Button disabled={pending}>{pending ? "Atualizando…" : "Atualizar"}</Button>
    </form>
  );
}

export function QuoteConversionForm({
  quoteId,
  total,
}: {
  quoteId: string;
  total: number | string;
  cashSessionId?: string | null;
}) {
  const [state, action, pending] = useActionState(convertQuote, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="quoteId" value={quoteId} />
      <label className="block text-sm font-medium">
        Pagamento
        <select name="method" className="mt-2 h-10 w-full rounded-lg border bg-white px-3">
          <option value="PIX">Pix</option>
          <option value="CASH">Dinheiro</option>
          <option value="CREDIT_CARD">Crédito</option>
          <option value="DEBIT_CARD">Débito</option>
          <option value="BANK_TRANSFER">Transferência</option>
        </select>
      </label>
      <label className="block text-sm font-medium">
        Valor
        <Input className="mt-2" name="amount" type="number" step="0.01" defaultValue={Number(total).toFixed(2)} />
      </label>
      <Input name="reference" placeholder="Referência" />
      <Feedback state={state} />
      <Button className="w-full" disabled={pending}>
        {pending ? "Convertendo…" : "Converter em venda"}
      </Button>
    </form>
  );
}

function Feedback({ state }: { state: { error?: string; success?: string } }) {
  return (
    <>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.success && <p className="text-sm text-emerald-600">{state.success}</p>}
    </>
  );
}

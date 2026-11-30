"use client";

import { useActionState } from "react";
import { cancelPayable, createPayable, settlePayable, type FinanceState } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Supplier = { id: string; name: string };
const initial: FinanceState = {};

export function PayableForm({ suppliers }: { suppliers: Supplier[] }) {
  const [state, action, pending] = useActionState(createPayable, initial);
  return (
    <form action={action} className="space-y-3">
      <label className="block text-sm font-medium">
        Fornecedor
        <select name="supplierId" className="mt-2 h-10 w-full rounded-lg border bg-white px-3">
          <option value="">Não informado</option>
          {suppliers.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block text-sm font-medium">
        Descrição
        <Input name="description" className="mt-2" required />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-medium">
          Valor
          <Input name="amount" className="mt-2" type="number" min="0.01" step="0.01" required />
        </label>
        <label className="text-sm font-medium">
          Vencimento
          <Input name="dueDate" className="mt-2" type="date" required />
        </label>
      </div>
      <label className="block text-sm font-medium">
        Categoria
        <Input name="category" className="mt-2" />
      </label>
      <Feedback state={state} />
      <Button disabled={pending}>{pending ? "Criando…" : "Criar conta"}</Button>
    </form>
  );
}

export function SettlePayableForm({
  payableId,
}: {
  payableId: string;
  cashSessionId?: string | null;
}) {
  const [state, action, pending] = useActionState(settlePayable, initial);
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="payableId" value={payableId} />
      <select name="paymentMethod" className="h-9 w-full rounded-lg border bg-white px-2 text-xs">
        <option value="PIX">Pix</option>
        <option value="BANK_TRANSFER">Transferência</option>
        <option value="BOLETO">Boleto</option>
        <option value="CASH">Dinheiro</option>
        <option value="CREDIT_CARD">Crédito</option>
        <option value="DEBIT_CARD">Débito</option>
        <option value="OTHER">Outro</option>
      </select>
      <Feedback state={state} />
      <Button className="h-9 w-full" disabled={pending}>
        {pending ? "Quitando…" : "Quitar"}
      </Button>
    </form>
  );
}

export function CancelPayableForm({ payableId }: { payableId: string }) {
  const [state, action, pending] = useActionState(cancelPayable, initial);
  return (
    <form action={action} className="mt-2 flex gap-2">
      <input type="hidden" name="payableId" value={payableId} />
      <Input name="reason" className="h-8" required minLength={5} placeholder="Motivo para cancelar" />
      <Button variant="ghost" className="h-8 px-2 text-xs text-red-600" disabled={pending}>
        Cancelar
      </Button>
      {state.error && <span className="text-xs text-red-600">{state.error}</span>}
    </form>
  );
}

function Feedback({ state }: { state: { error?: string; success?: string } }) {
  return (
    <>
      {state.error && <p className="text-xs text-red-600">{state.error}</p>}
      {state.success && <p className="text-xs text-emerald-600">{state.success}</p>}
    </>
  );
}

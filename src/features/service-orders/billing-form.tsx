"use client";

import { FormEvent, useActionState, useState, useTransition } from "react";
import { Plus, Minus } from "lucide-react";
import { billServiceOrder, refundServiceOrder } from "./actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/utils";

type Method = "CASH" | "PIX" | "CREDIT_CARD" | "DEBIT_CARD" | "BANK_TRANSFER" | "BOLETO" | "OTHER";
type Payment = { method: Method; amount: string; reference: string };
const labels: Record<Method, string> = {
  CASH: "Dinheiro",
  PIX: "Pix",
  CREDIT_CARD: "Crédito",
  DEBIT_CARD: "Débito",
  BANK_TRANSFER: "Transferência",
  BOLETO: "Boleto",
  OTHER: "Outro",
};

export function ServiceOrderBillingForm({
  serviceOrderId,
  amount,
}: {
  serviceOrderId: string;
  amount: number;
  cashSessionId?: string | null;
}) {
  const [payments, setPayments] = useState<Payment[]>(
    amount > 0 ? [{ method: "PIX", amount: amount.toFixed(2), reference: "" }] : [],
  );
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<{ error?: string; success?: string }>({});
  const sum = payments.reduce((total, payment) => total + (Number(payment.amount) || 0), 0);

  function submit(event: FormEvent) {
    event.preventDefault();
    startTransition(async () =>
      setState(
        await billServiceOrder({
          serviceOrderId,
          payments: payments.map((payment) => ({ ...payment, amount: Number(payment.amount) })),
        }),
      ),
    );
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p className="text-sm">
        Restante a faturar: <strong>{formatCurrency(amount)}</strong>
      </p>
      {payments.map((payment, index) => (
        <div key={index} className="space-y-2 rounded-lg bg-slate-50 p-3">
          <div className="flex gap-2">
            <select
              value={payment.method}
              onChange={(event) =>
                setPayments((rows) =>
                  rows.map((row, i) => (i === index ? { ...row, method: event.target.value as Method } : row)),
                )
              }
              className="h-10 flex-1 rounded-lg border bg-white px-2 text-sm"
            >
              {Object.entries(labels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {payments.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                className="px-2"
                onClick={() => setPayments((rows) => rows.filter((_, i) => i !== index))}
              >
                <Minus className="h-4 w-4" />
              </Button>
            )}
          </div>
          <Input
            type="number"
            step="0.01"
            min="0.01"
            value={payment.amount}
            onChange={(event) =>
              setPayments((rows) =>
                rows.map((row, i) => (i === index ? { ...row, amount: event.target.value } : row)),
              )
            }
          />
          <Input
            placeholder="Referência"
            value={payment.reference}
            onChange={(event) =>
              setPayments((rows) =>
                rows.map((row, i) => (i === index ? { ...row, reference: event.target.value } : row)),
              )
            }
          />
        </div>
      ))}
      <Button
        type="button"
        variant="secondary"
        className="w-full"
        onClick={() => setPayments((rows) => [...rows, { method: "PIX", amount: "", reference: "" }])}
      >
        <Plus className="h-4 w-4" />
        Outro pagamento
      </Button>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.success && <p className="text-sm text-emerald-600">{state.success}</p>}
      <Button
        className="w-full"
        disabled={pending || Math.round(sum * 100) !== Math.round(amount * 100)}
      >
        {pending ? "Faturando…" : "Faturar O.S."}
      </Button>
    </form>
  );
}

export function ServiceOrderRefundForm({
  serviceOrderId,
}: {
  serviceOrderId: string;
  cashSessionId?: string | null;
  hasCashPayment?: boolean;
}) {
  const [state, action, pending] = useActionState(refundServiceOrder, {});
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="serviceOrderId" value={serviceOrderId} />
      <Input name="reason" required minLength={5} placeholder="Motivo do estorno" />
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      {state.success && <p className="text-sm text-emerald-600">{state.success}</p>}
      <Button variant="danger" disabled={pending}>
        {pending ? "Estornando…" : "Estornar faturamento"}
      </Button>
    </form>
  );
}

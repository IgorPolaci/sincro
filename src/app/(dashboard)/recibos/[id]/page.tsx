import Link from "next/link";
import { notFound } from "next/navigation";
import { Copy, MessageCircle, Printer } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getMyPermissionSet, requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { CancelReceiptModal } from "@/features/receipts/cancel-receipt-modal";
import { formatShortDateBr } from "@/features/receipts/format-receipt-date";
import { fetchReceiptById } from "@/features/receipts/queries";
import { formatCentsBrl, reaisToCents } from "@/features/receipts/receipt-math";
import { ReceiptSheet } from "@/features/receipts/receipt-sheet";
import {
  RECEIPT_PAYMENT_LABELS,
  buildReceiptWhatsAppText,
  type ReceiptPaymentMethod,
} from "@/features/receipts/receipt-text";

export const metadata = { title: "Detalhe do recibo" };

export default async function ReceiptDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAccess("receipt.view");
  const [{ id }, { current }, permSet] = await Promise.all([
    params,
    getBusinessUnitContext(),
    getMyPermissionSet(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") notFound();

  const receipt = await fetchReceiptById(id, current.id);
  if (!receipt) notFound();

  const canCreate = permSet.has("receipt.create");
  const canCancel = permSet.has("receipt.cancel");

  const waUrl = buildWhatsAppUrl(
    receipt.customer_phone,
    buildReceiptWhatsAppText({
      number: receipt.number,
      customer_name: receipt.customer_name,
      total: receipt.total,
      warranty_days: receipt.warranty_days,
      items: receipt.items,
    }),
  );

  return (
    <>
      <PageHeader
        title={`Recibo ${receipt.number}`}
        description={`${receipt.customer_name} · Emitido em ${formatShortDateBr(receipt.issued_on)}`}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={receipt.status === "ISSUED" ? "success" : "danger"}>
              {receipt.status === "ISSUED" ? "Emitido" : "Cancelado"}
            </Badge>
            <Link
              href={`/recibos/${receipt.id}/imprimir`}
              className="bg-primary hover:bg-primary-dark inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold text-white transition"
            >
              <Printer className="h-4 w-4" />
              Imprimir A4
            </Link>
            <Link
              href={`/recibos/${receipt.id}/imprimir?format=thermal80`}
              className="border-border bg-card hover:bg-surface-elevated inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition"
            >
              <Printer className="h-4 w-4" />
              Térmico 80mm
            </Link>
            {canCreate && (
              <Link
                href={`/recibos/novo?duplicate=${receipt.id}`}
                className="border-border bg-card hover:bg-surface-elevated inline-flex h-9 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition"
              >
                <Copy className="h-4 w-4" />
                Duplicar
              </Link>
            )}
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 text-sm font-semibold text-emerald-400 transition hover:bg-emerald-500/20"
              >
                <MessageCircle className="h-4 w-4" />
                WhatsApp
              </a>
            )}
            {canCancel && receipt.status === "ISSUED" && (
              <CancelReceiptModal
                receiptId={receipt.id}
                receiptNumber={receipt.number}
                label="Cancelar recibo"
                triggerClassName="inline-flex h-9 items-center gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 text-sm font-semibold text-red-400 transition hover:bg-red-500/20"
              />
            )}
          </div>
        }
      />

      {receipt.status === "CANCELLED" && (
        <Card className="border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
          <p className="font-bold">Recibo cancelado</p>
          <p className="mt-1">Motivo: {receipt.cancellation_reason || "—"}</p>
          <p className="mt-1 text-xs text-red-300">
            Cancelado por {receipt.cancelled_by_name ?? "Usuário"} em{" "}
            {receipt.cancelled_at
              ? new Intl.DateTimeFormat("pt-BR", {
                  dateStyle: "short",
                  timeStyle: "short",
                  timeZone: "America/Sao_Paulo",
                }).format(new Date(receipt.cancelled_at))
              : "—"}
          </p>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="overflow-auto rounded-2xl border bg-slate-200 p-4">
          <ReceiptSheet receipt={receipt} format="A4" preview />
        </div>

        <aside className="space-y-4">
          <Card className="p-5 text-sm">
            <h2 className="font-semibold">Resumo financeiro</h2>
            <dl className="mt-3 space-y-2">
              <div className="flex justify-between">
                <dt className="text-muted">Desconto</dt>
                <dd className="tabular-nums">
                  {formatCentsBrl(reaisToCents(receipt.discount))}
                </dd>
              </div>
              <div className="flex justify-between border-t pt-2 font-bold">
                <dt>Total</dt>
                <dd className="tabular-nums">
                  {formatCentsBrl(reaisToCents(receipt.total))}
                </dd>
              </div>
            </dl>
            <div className="mt-4 space-y-1.5 border-t pt-3">
              <p className="text-muted text-xs font-semibold uppercase">Pagamentos</p>
              {receipt.payments.map((p, idx) => (
                <div key={idx} className="flex justify-between text-xs">
                  <span>
                    {RECEIPT_PAYMENT_LABELS[p.method as ReceiptPaymentMethod] ?? p.method}
                    {p.method === "CREDIT_CARD" && p.installments && p.installments > 1
                      ? ` (${p.installments}x)`
                      : ""}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatCentsBrl(reaisToCents(p.amount))}
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="space-y-2 p-5 text-xs">
            <h2 className="text-sm font-semibold">Auditoria e impressões</h2>
            <p className="text-muted">
              Emitido por <strong className="text-foreground">{receipt.created_by_name ?? "Usuário"}</strong>
            </p>
            <p className="text-muted">
              Impressões registradas:{" "}
              <strong className="text-foreground">{receipt.printed_count}</strong>
            </p>
            {receipt.last_printed_at && (
              <p className="text-muted">
                Última impressão:{" "}
                {new Intl.DateTimeFormat("pt-BR", {
                  dateStyle: "short",
                  timeStyle: "short",
                  timeZone: "America/Sao_Paulo",
                }).format(new Date(receipt.last_printed_at))}
              </p>
            )}
            <p className="border-t pt-2 text-muted">
              Recibos emitidos não podem ser editados. Para corrigir, clique em{" "}
              <strong className="text-foreground">Duplicar</strong> e cancele este recibo.
            </p>
          </Card>
        </aside>
      </div>
    </>
  );
}

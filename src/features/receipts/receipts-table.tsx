"use client";

import Link from "next/link";
import { Copy, Eye, MessageCircle, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { maskDocument } from "@/lib/br-documents";
import { buildWhatsAppUrl } from "@/lib/whatsapp";
import { CancelReceiptModal } from "./cancel-receipt-modal";
import { formatShortDateBr } from "./format-receipt-date";
import { formatCentsBrl, reaisToCents } from "./receipt-math";
import { buildReceiptItemSummary, buildReceiptWhatsAppText } from "./receipt-text";
import type { ReceiptRecord } from "./types";

export function ReceiptsTable({
  receipts,
  canCreate,
  canCancel,
}: {
  receipts: ReceiptRecord[];
  canCreate: boolean;
  canCancel: boolean;
}) {
  if (!receipts.length) {
    return (
      <div className="px-6 py-12 text-center text-sm text-muted">
        Nenhum recibo encontrado para os filtros informados.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b text-xs font-semibold tracking-wide text-muted uppercase">
          <tr>
            <th className="px-4 py-3">Nº</th>
            <th className="px-4 py-3">Data</th>
            <th className="px-4 py-3">Cliente</th>
            <th className="px-4 py-3">Item</th>
            <th className="px-4 py-3 text-right">Total</th>
            <th className="px-4 py-3">Status</th>
            <th className="px-4 py-3 text-right">Ações</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {receipts.map((receipt) => {
            const summary = buildReceiptItemSummary(receipt.items);
            const maskedDoc = maskDocument(receipt.customer_document);
            const waText = buildReceiptWhatsAppText({
              number: receipt.number,
              customer_name: receipt.customer_name,
              total: receipt.total,
              warranty_days: receipt.warranty_days,
              items: receipt.items,
            });
            const waUrl = buildWhatsAppUrl(receipt.customer_phone, waText);

            return (
              <tr key={receipt.id} className="hover:bg-slate-50">
                <td className="px-4 py-3 font-semibold whitespace-nowrap">
                  <Link href={`/recibos/${receipt.id}`} className="hover:text-primary">
                    {receipt.number}
                  </Link>
                </td>
                <td className="px-4 py-3 whitespace-nowrap text-muted">
                  {formatShortDateBr(receipt.issued_on)}
                </td>
                <td className="px-4 py-3">
                  <p className="font-medium text-foreground">{receipt.customer_name}</p>
                  {maskedDoc && <p className="text-xs text-muted">{maskedDoc}</p>}
                </td>
                <td className="max-w-xs truncate px-4 py-3 text-muted" title={summary}>
                  {summary}
                </td>
                <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                  {formatCentsBrl(reaisToCents(receipt.total))}
                </td>
                <td className="px-4 py-3 whitespace-nowrap">
                  <Badge tone={receipt.status === "ISSUED" ? "success" : "danger"}>
                    {receipt.status === "ISSUED" ? "Emitido" : "Cancelado"}
                  </Badge>
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center justify-end gap-1.5">
                    <Link
                      href={`/recibos/${receipt.id}`}
                      title="Ver detalhes"
                      className="border-border inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-white/5"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Ver
                    </Link>
                    <Link
                      href={`/recibos/${receipt.id}/imprimir`}
                      title="Imprimir recibo"
                      className="border-border inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-white/5"
                    >
                      <Printer className="h-3.5 w-3.5" />
                      Imprimir
                    </Link>
                    {canCreate && (
                      <Link
                        href={`/recibos/novo?duplicate=${receipt.id}`}
                        title="Duplicar recibo"
                        className="border-border inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium hover:bg-white/5"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        Duplicar
                      </Link>
                    )}
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Enviar resumo no WhatsApp"
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-400 hover:bg-emerald-500/20"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {canCancel && receipt.status === "ISSUED" && (
                      <CancelReceiptModal receiptId={receipt.id} receiptNumber={receipt.number} />
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

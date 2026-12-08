import { Scissors } from "lucide-react";
import { MH_BRAND } from "@/lib/brand";
import { formatShortDateBr } from "./format-receipt-date";
import { calculateReceiptTotals, formatCentsBrl, reaisToCents } from "./receipt-math";
import {
  DEFAULT_MH_ISSUER,
  RECEIPT_PAYMENT_LABELS,
  buildReceiptBody,
  type ReceiptBodyItem,
  type ReceiptPaymentMethod,
} from "./receipt-text";
import type { ReceiptIssuerSnapshot, ReceiptPaymentItem } from "./types";

export type ReceiptSheetData = {
  number?: string | null;
  status?: "ISSUED" | "CANCELLED";
  customer_name: string;
  customer_document?: string | null;
  customer_phone?: string | null;
  customer_address?: string | null;
  issued_on: string;
  city: string;
  discount: number;
  total: number;
  amount_in_words: string;
  warranty_days: number;
  warranty_text: string;
  notes?: string | null;
  show_signatures?: boolean;
  issuer_snapshot?: Partial<ReceiptIssuerSnapshot> | null;
  items: ReadonlyArray<ReceiptBodyItem>;
  payments: ReadonlyArray<ReceiptPaymentItem>;
};

export type ReceiptPaperFormat = "A4" | "THERMAL_80";

function splitWarrantyParagraphs(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  if (trimmed.includes("\n")) {
    return trimmed
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean);
  }
  return trimmed
    .split(/(?<=;)\s+(?=ESTA GARANTIA\b)/i)
    .map((line) => line.trim())
    .filter(Boolean);
}

function renderWarrantyParagraph(text: string) {
  const tokens = text.split(/(NÃO COBRE:|COBRE|\d+\s+DIAS?)/g);
  return tokens.map((token, index) => {
    if (token === "COBRE" || token === "NÃO COBRE:" || /^\d+\s+DIAS?$/.test(token)) {
      return <strong key={index}>{token}</strong>;
    }
    return <span key={index}>{token}</span>;
  });
}

export function ReceiptSheet({
  receipt,
  format = "A4",
  twoCopies = false,
  preview = false,
}: {
  receipt: ReceiptSheetData;
  format?: ReceiptPaperFormat;
  twoCopies?: boolean;
  preview?: boolean;
}) {
  const issuer: ReceiptIssuerSnapshot = {
    name: receipt.issuer_snapshot?.name?.trim() || DEFAULT_MH_ISSUER.name,
    document: receipt.issuer_snapshot?.document?.trim() || DEFAULT_MH_ISSUER.document,
    address: receipt.issuer_snapshot?.address?.trim() || DEFAULT_MH_ISSUER.address,
    phone: receipt.issuer_snapshot?.phone?.trim() || DEFAULT_MH_ISSUER.phone,
    email: receipt.issuer_snapshot?.email ?? null,
    logo_url: receipt.issuer_snapshot?.logo_url ?? null,
  };

  const totals = calculateReceiptTotals({
    items: receipt.items.map((item) => ({
      quantity: item.quantity,
      unitPriceCents: reaisToCents(item.unit_price),
      discountCents: reaisToCents(item.discount ?? 0),
    })),
    discountCents: reaisToCents(receipt.discount),
    payments: receipt.payments.map((p) => ({
      method: p.method,
      amountCents: reaisToCents(p.amount),
    })),
  });

  const resolvedTotal = receipt.total > 0 ? receipt.total : totals.totalCents / 100;
  const body = buildReceiptBody({
    customer_name: receipt.customer_name,
    customer_document: receipt.customer_document,
    total: resolvedTotal,
    amount_in_words: receipt.amount_in_words,
    issued_on: receipt.issued_on,
    city: receipt.city,
    items: receipt.items,
  });

  const isCancelled = receipt.status === "CANCELLED";

  if (format === "THERMAL_80") {
    return (
      <article
        style={{ backgroundColor: "#ffffff", color: "#000000" }}
        className="print-sheet print-sheet--80 relative overflow-hidden"
      >
        {isCancelled && <CancelledWatermark compact />}
        <header className="border-b border-slate-900 pb-2 text-center">
          <div className="mb-1 flex justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={issuer.logo_url || MH_BRAND.mono}
              alt={issuer.name}
              className="h-11 w-auto object-contain"
            />
          </div>
          <p className="text-xs font-bold tracking-tight uppercase">{issuer.name}</p>
          <p className="text-[9.5px] text-slate-700">CNPJ: {issuer.document}</p>
          <p className="text-[9px] text-slate-600">{issuer.address}</p>
          <p className="text-[9.5px] text-slate-700">CELL: {issuer.phone}</p>
          <div className="mt-2 bg-slate-900 px-2 py-1 text-white">
            <p className="text-[11px] font-bold tracking-wider uppercase">RECIBO DE VENDA</p>
            {receipt.number && <p className="text-[10px] font-semibold">{receipt.number}</p>}
          </div>
        </header>

        <div className="mt-2 space-y-2 text-[10.5px] leading-snug">
          <div className="space-y-0.5 border-b border-dashed border-slate-300 pb-2">
            <p>
              <strong>CLIENTE:</strong> {body.customerNameUpper}
            </p>
            {body.documentFormatted && (
              <p>
                <strong>{body.documentLabel}:</strong> {body.documentFormatted}
              </p>
            )}
            {receipt.customer_phone && (
              <p>
                <strong>CONTATO:</strong> {receipt.customer_phone}
              </p>
            )}
            <p>
              <strong>DATA:</strong> {formatShortDateBr(receipt.issued_on)}
            </p>
          </div>

          <div className="space-y-1.5 border-b border-dashed border-slate-300 pb-2">
            {receipt.items.map((item, index) => {
              const lineCents = Math.max(
                0,
                Math.round(item.quantity * reaisToCents(item.unit_price)) -
                  reaisToCents(item.discount ?? 0),
              );
              return (
                <div key={index} className="space-y-0.5">
                  <div className="flex justify-between gap-2 font-semibold">
                    <span>
                      {item.quantity}×{" "}
                      {item.kind === "PHONE"
                        ? [item.brand, item.model].filter(Boolean).join(" ") || item.description
                        : item.description}
                    </span>
                    <span className="shrink-0 tabular-nums">{formatCentsBrl(lineCents)}</span>
                  </div>
                  {item.kind === "PHONE" && (
                    <p className="text-[9.5px] text-slate-600">
                      {[
                        item.storage && item.ram ? `${item.storage}/${item.ram}` : item.storage || item.ram,
                        item.color,
                        item.imei1 ? `IMEI1: ${item.imei1}` : null,
                        item.imei2 ? `IMEI2: ${item.imei2}` : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {item.kind !== "PHONE" && item.serial && (
                    <p className="text-[9.5px] text-slate-600">Série: {item.serial}</p>
                  )}
                </div>
              );
            })}
          </div>

          <div className="space-y-0.5 border-b border-dashed border-slate-300 pb-2 text-right tabular-nums">
            {receipt.discount > 0 && (
              <p className="text-[10px] text-slate-600">
                Desconto: - {formatCentsBrl(reaisToCents(receipt.discount))}
              </p>
            )}
            <p className="text-xs font-bold">TOTAL: {body.totalFormatted}</p>
            <p className="text-left text-[9.5px] text-slate-700">({body.amountInWords})</p>
            {receipt.payments.length > 0 && (
              <div className="pt-1 text-left text-[9.5px] text-slate-700">
                <strong>Pagamento:</strong>{" "}
                {receipt.payments
                  .map((p) => {
                    const label = RECEIPT_PAYMENT_LABELS[p.method as ReceiptPaymentMethod] ?? p.method;
                    const inst =
                      p.method === "CREDIT_CARD" && p.installments && p.installments > 1
                        ? ` ${p.installments}x`
                        : "";
                    return `${label}${inst} (${formatCentsBrl(reaisToCents(p.amount))})`;
                  })
                  .join(" + ")}
              </div>
            )}
          </div>

          {receipt.warranty_text && (
            <div className="space-y-1 text-[9px] leading-relaxed text-slate-700">
              <p className="text-center font-bold uppercase">TERMO DE GARANTIA</p>
              {splitWarrantyParagraphs(receipt.warranty_text).map((para, idx) => (
                <p key={idx} className="text-justify">
                  {renderWarrantyParagraph(para)}
                </p>
              ))}
            </div>
          )}

          {receipt.notes && (
            <p className="border-t border-dashed border-slate-300 pt-1.5 text-[9.5px] text-slate-700">
              <strong>Obs.:</strong> {receipt.notes}
            </p>
          )}

          {receipt.show_signatures && (
            <div className="pt-6 text-center text-[9.5px]">
              <div className="border-t border-dashed border-slate-500 pt-1">
                Assinatura do Cliente
              </div>
            </div>
          )}
        </div>
      </article>
    );
  }

  return (
    <article
      style={{ backgroundColor: "#ffffff", color: "#000000" }}
      className={`print-sheet relative overflow-hidden ${
        twoCopies ? "print-sheet--receipt-a4-two" : "print-sheet--receipt-a4"
      } ${preview ? "shadow-md" : ""}`}
    >
      {isCancelled && <CancelledWatermark />}
      <ReceiptA4Section
        issuer={issuer}
        receipt={receipt}
        body={body}
        compact={twoCopies}
        viaLabel={twoCopies ? "VIA CLIENTE" : undefined}
      />

      {twoCopies && (
        <>
          <div className="my-5 flex items-center gap-2 text-slate-400">
            <div className="flex-1 border-t border-dashed border-slate-400" />
            <Scissors className="h-3.5 w-3.5 shrink-0" />
            <div className="flex-1 border-t border-dashed border-slate-400" />
          </div>
          <ReceiptA4Section
            issuer={issuer}
            receipt={receipt}
            body={body}
            compact
            viaLabel="VIA LOJA"
          />
        </>
      )}
    </article>
  );
}

function ReceiptA4Section({
  issuer,
  receipt,
  body,
  compact,
  viaLabel,
}: {
  issuer: ReceiptIssuerSnapshot;
  receipt: ReceiptSheetData;
  body: ReturnType<typeof buildReceiptBody>;
  compact?: boolean;
  viaLabel?: string;
}) {
  const bodyTextClass = compact ? "text-[10pt] leading-[1.4]" : "text-[11.5pt] leading-[1.6]";
  const warrantyTextClass = compact ? "text-[8.5pt] leading-[1.35]" : "text-[10.5pt] leading-[1.5]";
  const warrantyParagraphs = splitWarrantyParagraphs(receipt.warranty_text);

  return (
    <section className="relative text-black" style={{ color: "#000000" }}>
      {/* Cabeçalho fiel ao modelo MH */}
      <header className="flex items-start justify-between gap-6">
        <div className="shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={issuer.logo_url || MH_BRAND.logo}
            alt={issuer.name}
            className={compact ? "h-16 w-auto object-contain" : "h-28 w-auto object-contain"}
          />
        </div>
        <div
          className={`text-right ${
            compact ? "space-y-0.5 text-[9pt] leading-snug" : "space-y-1.5 text-[11pt] leading-snug"
          }`}
        >
          <p className="font-bold uppercase">{issuer.name}</p>
          <p>CNPJ: {issuer.document}</p>
          <p className="uppercase">{issuer.address}</p>
          <p>CELL: {issuer.phone}</p>
          {(receipt.number || viaLabel) && (
            <p className="pt-0.5 text-[8.5pt] font-semibold tracking-wide text-slate-600 uppercase">
              {[receipt.number, viaLabel].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>
      </header>

      {/* Título centralizado */}
      <h1
        className={`text-center font-bold tracking-wide uppercase ${
          compact ? "mt-3 mb-3 text-[11.5pt]" : "mt-10 mb-8 text-[13pt]"
        }`}
      >
        RECIBO DE VENDA
      </h1>

      {/* Corpo principal */}
      <div className={`space-y-3.5 uppercase ${bodyTextClass}`}>
        <p>
          RECEBI(EMOS) DE: <strong>{body.customerNameUpper}</strong>
          {body.documentLabel && body.documentFormatted ? (
            <>
              {" "}
              {body.documentLabel} Nº {body.documentFormatted}
            </>
          ) : null}
        </p>

        <p>
          A IMPORTÂNCIA DE <strong>{body.totalFormatted}</strong> ({body.amountInWords})
        </p>

        {body.mode === "SINGLE_PHONE" && body.singlePhone && (
          <>
            <p>
              REFERENTE A COMPRA DE UM APARELHO DA MARCA: <strong>{body.singlePhone.brand}</strong>{" "}
              MODELO: <strong>{body.singlePhone.model}</strong>
            </p>
            <p>
              MEMÓRIA RAM: <strong>{body.singlePhone.memory}</strong> COR:{" "}
              <strong>{body.singlePhone.color}</strong>
              {(body.singlePhone.imei1 || body.singlePhone.imei2) && (
                <>
                  {" "}
                  IMEI:{" "}
                  {body.singlePhone.imei1 && <strong>{body.singlePhone.imei1}</strong>}{" "}
                  {body.singlePhone.imei2 && <strong>{body.singlePhone.imei2}</strong>}
                </>
              )}
            </p>
          </>
        )}

        {body.mode === "SINGLE_GENERIC" && body.singleGeneric && (
          <p>
            REFERENTE A COMPRA DE:{" "}
            <strong>
              {body.singleGeneric.quantity !== 1 ? `${body.singleGeneric.quantity}× ` : ""}
              {body.singleGeneric.description}
            </strong>
            {body.singleGeneric.serial ? ` · Nº DE SÉRIE: ${body.singleGeneric.serial}` : ""}
          </p>
        )}

        {body.mode === "MULTI_ITEM" && body.multiItems && (
          <div className="space-y-1.5">
            <p>REFERENTE À COMPRA DOS SEGUINTES ITENS:</p>
            <ol className="list-decimal space-y-1 pl-6">
              {body.multiItems.map((item) => (
                <li key={item.index}>
                  <strong>
                    {item.quantity}× [{item.kindLabel}] {item.description}
                  </strong>{" "}
                  — <strong>{item.totalFormatted}</strong>
                  {item.meta ? ` (${item.meta})` : ""}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>

      {/* Data alinhada à direita */}
      <p className={`text-right uppercase ${bodyTextClass} ${compact ? "mt-3" : "mt-8"}`}>
        {body.cityAndDateLine}
      </p>

      {/* Termo de garantia */}
      {warrantyParagraphs.length > 0 && (
        <div className={compact ? "mt-3 space-y-1.5" : "mt-10 space-y-3"}>
          <h2
            className={`text-center font-bold uppercase ${
              compact ? "mb-1 text-[10pt]" : "mb-2 text-[11.5pt]"
            }`}
          >
            TERMO DE GARANTIA
          </h2>
          {warrantyParagraphs.map((para, idx) => {
            const isCentered =
              idx === 0 || (warrantyParagraphs.length >= 3 && idx === 1 && /COBRE APENAS/i.test(para));
            return (
              <p
                key={idx}
                className={`uppercase ${warrantyTextClass} ${
                  isCentered ? "text-center" : "text-justify"
                }`}
              >
                {renderWarrantyParagraph(para)}
              </p>
            );
          })}
        </div>
      )}

      {/* Observações opcionais */}
      {receipt.notes && receipt.notes.trim() !== "" && (
        <p className={`mt-4 text-slate-700 ${compact ? "text-[8.5pt]" : "text-[9.5pt]"}`}>
          <strong>Observações:</strong> {receipt.notes}
        </p>
      )}

      {/* Linhas de assinatura opcionais */}
      {receipt.show_signatures && (
        <div className={`grid grid-cols-2 gap-10 ${compact ? "mt-7" : "mt-14"}`}>
          <div className="text-center text-[9.5pt]">
            <div className="border-t border-black pt-1 uppercase">{issuer.name}</div>
          </div>
          <div className="text-center text-[9.5pt]">
            <div className="border-t border-black pt-1 uppercase">{body.customerNameUpper}</div>
          </div>
        </div>
      )}
    </section>
  );
}

function CancelledWatermark({ compact = false }: { compact?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
    >
      <span
        className={`-rotate-35 rounded-xl border-4 border-red-600/35 px-6 py-2 font-black tracking-[0.22em] text-red-600/30 uppercase select-none ${
          compact ? "text-2xl" : "text-5xl"
        }`}
      >
        CANCELADO
      </span>
    </div>
  );
}

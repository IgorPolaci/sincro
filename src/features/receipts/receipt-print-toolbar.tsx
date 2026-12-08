"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Copy, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ReceiptPrintToolbar({
  receiptId,
  receiptNumber,
  format,
  twoCopies,
  autoprint,
}: {
  receiptId: string;
  receiptNumber: string;
  format: "A4" | "THERMAL_80";
  twoCopies: boolean;
  autoprint?: boolean;
}) {
  const router = useRouter();

  useEffect(() => {
    if (!autoprint) return;
    const timer = setTimeout(() => {
      window.print();
    }, 250);
    return () => clearTimeout(timer);
  }, [autoprint]);

  return (
    <div className="print:hidden fixed inset-x-0 top-0 z-50 border-b bg-white/95 px-4 py-3 text-slate-900 shadow-sm backdrop-blur">
      <div className="mx-auto flex w-full max-w-[210mm] flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => router.push(`/recibos/${receiptId}`)}>
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </Button>
          <span className="hidden text-sm font-semibold sm:inline">Recibo · {receiptNumber}</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border bg-slate-100 p-0.5 text-xs font-semibold">
            <Link
              href={`/recibos/${receiptId}/imprimir?format=a4`}
              className={`rounded-md px-2.5 py-1.5 transition ${
                format === "A4" && !twoCopies ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              A4
            </Link>
            <Link
              href={`/recibos/${receiptId}/imprimir?format=a4&vias=2`}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 transition ${
                format === "A4" && twoCopies ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Copy className="h-3 w-3" />
              2 vias A4
            </Link>
            <Link
              href={`/recibos/${receiptId}/imprimir?format=thermal80`}
              className={`rounded-md px-2.5 py-1.5 transition ${
                format === "THERMAL_80" ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Térmico 80 mm
            </Link>
          </div>

          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Imprimir
          </Button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { ArrowLeft, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";

export function PrintToolbar({ orderNumber }: { orderNumber?: string }) {
  const router = useRouter();
  return (
    <div className="print:hidden fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-3 border-b bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
      <div className="mx-auto flex w-full max-w-[210mm] items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="secondary" onClick={() => router.back()}>
            <ArrowLeft className="h-4 w-4" />
            Voltar
          </Button>
          {orderNumber && (
            <span className="hidden text-sm font-semibold sm:inline">
              Ficha de impressão · {orderNumber}
            </span>
          )}
        </div>
        <Button onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          Imprimir ficha
        </Button>
      </div>
    </div>
  );
}

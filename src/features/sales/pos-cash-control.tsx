"use client";

import { Landmark } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { CashMovementForm, CloseCashForm, OpenCashForm } from "@/features/cash/cash-forms";

export function PosCashControl({
  cashSessionId,
  registerId,
  registerName = "Caixa principal",
  compact = false,
}: {
  cashSessionId: string | null;
  registerId: string | null;
  registerName?: string;
  compact?: boolean;
}) {
  if (!cashSessionId && !registerId) return null;

  if (!cashSessionId && registerId) {
    return (
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-primary" />
            <h2 className="text-sm font-semibold">Controle de caixa do PDV ({registerName})</h2>
          </div>
          <Badge tone="neutral">CAIXA FECHADO</Badge>
        </div>
        <p className="mt-2 text-xs text-muted">
          Vendas em Pix, cartão ou boleto podem ser concluídas normalmente. Para receber ou estornar pagamentos em
          dinheiro no PDV, abra a sessão de caixa abaixo.
        </p>
        <div className="mt-4 max-w-sm">
          <OpenCashForm registerId={registerId} />
        </div>
      </Card>
    );
  }

  if (!cashSessionId) return null;

  return (
    <Card className="p-5">
      <details className="group" open={!compact && false}>
        <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Landmark className="h-4 w-4 text-primary" />
            <span className="text-sm font-semibold">Caixa operacional do PDV ({registerName})</span>
          </div>
          <div className="flex items-center gap-3">
            <Badge tone="success">CAIXA ABERTO</Badge>
            <span className="text-xs font-medium text-primary underline">Gerenciar caixa</span>
          </div>
        </summary>
        <div className="mt-5 grid gap-5 border-t pt-5 lg:grid-cols-2">
          <div>
            <h3 className="mb-3 text-sm font-semibold">Suprimento ou sangria</h3>
            <CashMovementForm sessionId={cashSessionId} />
          </div>
          <div>
            <h3 className="mb-3 text-sm font-semibold">Fechar caixa</h3>
            <CloseCashForm sessionId={cashSessionId} />
          </div>
        </div>
      </details>
    </Card>
  );
}

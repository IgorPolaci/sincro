"use client";

import { Fragment, useState } from "react";
import Link from "next/link";
import {
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
} from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { formatCurrency } from "@/lib/utils";
import { SP_TIMEZONE } from "@/features/service-orders/dashboard-utils";
import {
  formatShoppingListText,
  type ShortageItem,
} from "@/features/service-orders/reports/shortages";

type ShortagesViewProps = {
  items: ReadonlyArray<ShortageItem>;
  canViewRevenue: boolean;
};

function formatDateSP(value: string | null): string {
  if (!value) return "Sem prazo";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Sem prazo";
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    dateStyle: "short",
  }).format(date);
}

const qtyFormatter = new Intl.NumberFormat("pt-BR", {
  maximumFractionDigits: 2,
});

export function ShortagesView({ items, canViewRevenue }: ShortagesViewProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set());
  const [copied, setCopied] = useState(false);

  const toggleExpand = (productId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
  };

  const handleCopyShoppingList = async () => {
    const text = formatShoppingListText(items);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Ignore clipboard failures on restricted contexts
    }
  };

  return (
    <section className="bg-card border-border overflow-hidden rounded-2xl border shadow-sm">
      <div className="border-border flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3.5 sm:px-5">
        <div>
          <h2 className="text-foreground text-sm font-bold sm:text-base">
            Peças necessárias vs. estoque atual
          </h2>
          <p className="text-muted text-xs">
            Ordenado pelo prazo de entrega mais próximo e maior tempo de espera.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={items.length === 0}
            onClick={handleCopyShoppingList}
            className="bg-primary hover:bg-primary-dark inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white transition-colors disabled:opacity-50"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Lista copiada!" : "Copiar lista de compra"}</span>
          </button>

          <Link
            href="/api/relatorios/assistencia/pecas.csv"
            className="border-border bg-surface-elevated text-foreground hover:bg-accent inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar CSV</span>
          </Link>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="Nenhuma peça em falta no momento"
          description="O estoque da unidade cobre todas as peças pendentes das O.S. em aberto."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-border bg-surface-elevated text-muted border-b text-xs font-semibold tracking-wider uppercase">
                <th className="w-8 px-3 py-3" />
                <th className="px-4 py-3">Peça / SKU</th>
                <th className="px-4 py-3 text-right">Demanda</th>
                <th className="px-4 py-3 text-right">Estoque</th>
                <th className="px-4 py-3 text-right">Faltante</th>
                <th className="px-4 py-3 text-right">O.S.</th>
                {canViewRevenue && <th className="px-4 py-3 text-right">Valor travado</th>}
                <th className="px-4 py-3 text-right">Espera</th>
                <th className="px-4 py-3 text-right">Prazo mais próximo</th>
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {items.map((item) => {
                const isExpanded = expandedIds.has(item.productId);
                return (
                  <Fragment key={item.productId}>
                    <tr
                      onClick={() => toggleExpand(item.productId)}
                      className="hover:bg-surface-elevated/50 cursor-pointer transition-colors"
                    >
                      <td className="text-muted px-3 py-3">
                        {isExpanded ? (
                          <ChevronDown className="h-4 w-4" />
                        ) : (
                          <ChevronRight className="h-4 w-4" />
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-foreground font-semibold">{item.productName}</p>
                        <p className="text-muted text-xs">{item.sku}</p>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {qtyFormatter.format(item.totalDemand)}
                      </td>
                      <td className="text-muted px-4 py-3 text-right tabular-nums">
                        {qtyFormatter.format(item.currentStock)}
                      </td>
                      <td className="px-4 py-3 text-right font-bold text-red-400 tabular-nums">
                        {qtyFormatter.format(item.shortage)}
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {item.blockedOrdersCount}
                      </td>
                      {canViewRevenue && (
                        <td className="px-4 py-3 text-right font-semibold tabular-nums">
                          {formatCurrency(item.blockedRevenueTotal)}
                        </td>
                      )}
                      <td className="text-muted px-4 py-3 text-right tabular-nums">
                        {item.oldestWaitingDays !== null
                          ? `${item.oldestWaitingDays}d`
                          : "—"}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap tabular-nums">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-semibold ${
                            item.isUrgent
                              ? "border-red-500/35 bg-red-500/15 text-red-300"
                              : "border-border bg-surface text-muted"
                          }`}
                        >
                          {formatDateSP(item.nearestDeadlineAt)}
                          {item.isUrgent && " · Urgente"}
                        </span>
                      </td>
                    </tr>

                    {isExpanded && (
                      <tr className="bg-surface/60">
                        <td colSpan={canViewRevenue ? 9 : 8} className="px-6 py-3">
                          <p className="text-muted mb-2 text-xs font-semibold uppercase">
                            O.S. aguardando esta peça
                          </p>
                          <div className="divide-border divide-y rounded-lg border">
                            {item.orders.map((ord) => (
                              <div
                                key={ord.id}
                                className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                              >
                                <div className="flex items-center gap-2">
                                  <Link
                                    href={`/ordens-de-servico/${ord.id}`}
                                    className="text-foreground hover:text-primary inline-flex items-center gap-1 font-bold"
                                  >
                                    {ord.number}
                                    <ExternalLink className="h-3 w-3 opacity-60" />
                                  </Link>
                                  <span className="text-foreground">{ord.customerName}</span>
                                </div>
                                <div className="text-muted flex items-center gap-3 tabular-nums">
                                  <span>Qtd: {qtyFormatter.format(ord.quantity)}</span>
                                  <span>Prazo: {formatDateSP(ord.estimatedDeliveryAt)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

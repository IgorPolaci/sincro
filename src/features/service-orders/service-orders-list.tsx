"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Clock, ExternalLink, Smartphone } from "lucide-react";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/shared/empty-state";
import { Pagination } from "@/components/shared/pagination";
import { formatCurrency, formatDate, formatTimeElapsed } from "@/lib/utils";
import {
  LIST_PAGE_SIZE,
  getInitials,
  getStatusColorStyle,
  type KanbanOrder,
  type KanbanStatus,
} from "./board-utils";
import type { BoardQuickFilter, FunnelGroupId } from "./dashboard-config";

type ServiceOrdersListProps = {
  orders: KanbanOrder[];
  statuses: KanbanStatus[];
  total: number;
  page: number;
  q: string;
  statusFilter?: string;
  grupo?: FunnelGroupId;
  filtro?: BoardQuickFilter;
  tecnico?: string;
};

export function ServiceOrdersList({
  orders,
  statuses,
  total,
  page,
  q,
  statusFilter,
  grupo,
  filtro,
  tecnico,
}: ServiceOrdersListProps) {
  const router = useRouter();
  const statusByCode = new Map(statuses.map((s) => [s.code, s]));

  if (orders.length === 0) {
    return (
      <Card className="os-list-shell p-10">
        <EmptyState
          title="Nenhuma ordem de serviço encontrada"
          description={
            q || statusFilter || grupo || filtro || tecnico
              ? "Tente ajustar o termo de busca ou limpar os filtros ativos."
              : "Abra uma nova O.S. para iniciar o atendimento na Assistência Técnica."
          }
        />
      </Card>
    );
  }

  return (
    <Card className="os-list-shell overflow-hidden">
      {/* Desktop Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-border bg-surface-elevated text-muted border-b text-xs font-semibold tracking-wider uppercase">
              <th className="px-4 py-3">O.S.</th>
              <th className="px-4 py-3">Cliente</th>
              <th className="px-4 py-3">Equipamento / IMEI</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Técnico</th>
              <th className="px-4 py-3">Entrada</th>
              <th className="px-4 py-3">Tempo no status</th>
              <th className="px-4 py-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-border divide-y">
            {orders.map((order) => {
              const status = statusByCode.get(order.status_code);
              const colorStyle = getStatusColorStyle(status?.color ?? "slate");
              const href = `/ordens-de-servico/${order.id}`;

              return (
                <tr
                  key={order.id}
                  onClick={() => router.push(href)}
                  className="hover:bg-surface-elevated/70 cursor-pointer transition-colors"
                >
                  <td className="px-4 py-3 font-bold whitespace-nowrap">
                    <Link
                      href={href}
                      onClick={(e) => e.stopPropagation()}
                      className="text-foreground hover:text-primary inline-flex items-center gap-1"
                    >
                      {order.number}
                      <ExternalLink className="h-3 w-3 opacity-50" />
                    </Link>
                  </td>
                  <td className="max-w-[220px] px-4 py-3">
                    <p className="text-foreground truncate font-medium">{order.customer_name}</p>
                    {order.customer_document && (
                      <p className="text-muted truncate text-xs">{order.customer_document}</p>
                    )}
                  </td>
                  <td className="max-w-[240px] px-4 py-3">
                    <p className="text-foreground flex items-center gap-1.5 truncate">
                      <Smartphone className="text-muted h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">{order.equipment_name}</span>
                    </p>
                    {order.imei && (
                      <p className="text-muted truncate text-xs">IMEI: {order.imei}</p>
                    )}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${colorStyle.badgeClass}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${colorStyle.dotClass}`} />
                      {status?.name ?? order.status_code}
                    </span>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex items-center gap-2">
                      <span className="border-border bg-surface-elevated text-foreground inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[10px] font-bold">
                        {getInitials(order.assigned_technician_name)}
                      </span>
                      <span className="text-muted max-w-[140px] truncate text-xs">
                        {order.assigned_technician_name ?? "Sem técnico"}
                      </span>
                    </div>
                  </td>
                  <td className="text-muted px-4 py-3 text-xs whitespace-nowrap tabular-nums">
                    {formatDate(order.created_at)}
                  </td>
                  <td className="text-muted px-4 py-3 text-xs whitespace-nowrap tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />
                      {formatTimeElapsed(order.status_entered_at)}
                    </span>
                  </td>
                  <td className="text-foreground px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">
                    {formatCurrency(order.total)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Stacked Cards */}
      <div className="divide-border divide-y md:hidden">
        {orders.map((order) => {
          const status = statusByCode.get(order.status_code);
          const colorStyle = getStatusColorStyle(status?.color ?? "slate");
          return (
            <Link
              key={order.id}
              href={`/ordens-de-servico/${order.id}`}
              className="hover:bg-surface-elevated/60 block space-y-2 p-4 transition-colors"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-foreground text-sm font-bold">{order.number}</span>
                <span className="text-foreground text-sm font-semibold tabular-nums">
                  {formatCurrency(order.total)}
                </span>
              </div>
              <p className="text-foreground text-sm font-medium">{order.customer_name}</p>
              <p className="text-muted flex items-center gap-1 text-xs">
                <Smartphone className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">
                  {order.equipment_name}
                  {order.imei ? ` · ${order.imei}` : ""}
                </span>
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${colorStyle.badgeClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${colorStyle.dotClass}`} />
                  {status?.name ?? order.status_code}
                </span>
                <div className="text-muted flex items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {formatTimeElapsed(order.status_entered_at)}
                  </span>
                  <span className="border-border bg-surface-elevated text-foreground inline-flex h-5 w-5 items-center justify-center rounded-full border text-[9px] font-bold">
                    {getInitials(order.assigned_technician_name)}
                  </span>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      <Pagination
        page={page}
        total={total}
        pageSize={LIST_PAGE_SIZE}
        q={q || undefined}
        extraParams={{
          view: "list",
          status: statusFilter,
          grupo,
          filtro,
          tecnico,
        }}
      />
    </Card>
  );
}

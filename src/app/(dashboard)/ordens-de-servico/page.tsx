import Link from "next/link";
import { Plus, Search, X } from "lucide-react";
import { z } from "zod";
import { BackButton } from "@/components/shared/back-button";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Card } from "@/components/ui/card";
import { getBusinessUnitContext } from "@/lib/business-units";
import { requireAccess } from "@/lib/access";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import {
  buildBoardHref,
  resolveBoardView,
} from "@/features/service-orders/board-utils";
import {
  BOARD_QUICK_FILTERS,
  BOARD_QUICK_FILTER_IDS,
  FUNNEL_GROUP_IDS,
  getFunnelGroupById,
  matchesFunnelGroup,
  type BoardQuickFilter,
  type FunnelGroupId,
} from "@/features/service-orders/dashboard-config";
import { ColumnSettings } from "@/features/service-orders/column-settings";
import {
  fetchKanbanInitialData,
  fetchServiceOrderStatuses,
  fetchServiceOrdersListPage,
} from "@/features/service-orders/queries";
import { ServiceOrdersKanban } from "@/features/service-orders/service-orders-kanban";
import { ServiceOrdersList } from "@/features/service-orders/service-orders-list";
import { ViewToggle } from "@/features/service-orders/view-toggle";

export const metadata = { title: "Ordens de serviço" };

export default async function ServiceOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    view?: string;
    page?: string;
    grupo?: string;
    filtro?: string;
    tecnico?: string;
  }>;
}) {
  await requireAccess("service_order.view");
  const [
    {
      q: rawQuery = "",
      status: rawStatus = "",
      view: rawView,
      page: rawPage,
      grupo: rawGrupo,
      filtro: rawFiltro,
      tecnico: rawTecnico,
    },
    supabase,
    { current },
  ] = await Promise.all([searchParams, createClient(), getBusinessUnitContext()]);

  if (current?.type !== "TECHNICAL_ASSISTANCE") {
    return (
      <>
        <PageHeader
          title="Ordens de serviço"
          description="Operação exclusiva da Assistência Técnica."
        />
        <Card className="p-10">
          <EmptyState
            title="Selecione Assistência Técnica"
            description="Use o seletor no topo para acessar as ordens de serviço e o estoque de peças deste segmento."
          />
        </Card>
      </>
    );
  }

  const q = z.string().trim().max(120).catch("").parse(rawQuery);
  const activeStatusFilter = rawStatus.trim() || undefined;
  const activeGroup: FunnelGroupId | undefined = z
    .enum(FUNNEL_GROUP_IDS)
    .optional()
    .catch(undefined)
    .parse(rawGrupo?.trim() || undefined);
  const activeQuickFilter: BoardQuickFilter | undefined = z
    .enum(BOARD_QUICK_FILTER_IDS)
    .optional()
    .catch(undefined)
    .parse(rawFiltro?.trim() || undefined);
  const activeTechId: string | undefined = z
    .union([z.uuid(), z.literal("none")])
    .optional()
    .catch(undefined)
    .parse(rawTecnico?.trim() || undefined);

  const hasExplicitViewParam = rawView === "kanban" || rawView === "list";
  const currentView = resolveBoardView(rawView);
  const page = Math.max(1, Number.parseInt(rawPage ?? "1", 10) || 1);

  const [{ activeStatuses, hiddenStatuses }, canManageColumns, techProfile] = await Promise.all([
    fetchServiceOrderStatuses(supabase, current.id),
    can({ businessUnitId: current.id }, "service_catalog.manage"),
    activeTechId && activeTechId !== "none"
      ? supabase
          .from("profiles")
          .select("id,name")
          .eq("id", activeTechId)
          .maybeSingle()
          .then((res) => res.data)
      : Promise.resolve(null),
  ]);

  const visibleKanbanStatuses = activeGroup
    ? activeStatuses.filter((status) => matchesFunnelGroup(status.code, activeGroup))
    : activeStatuses;

  const listData =
    currentView === "list"
      ? await fetchServiceOrdersListPage(supabase, current.id, {
          page,
          q,
          statusCode: activeStatusFilter,
          grupo: activeGroup,
          filtro: activeQuickFilter,
          tecnico: activeTechId,
          statuses: activeStatuses,
        })
      : null;

  const kanbanData =
    currentView === "kanban"
      ? await fetchKanbanInitialData(supabase, current.id, visibleKanbanStatuses, q, {
          grupo: activeGroup,
          filtro: activeQuickFilter,
          tecnico: activeTechId,
        })
      : null;

  const activeGroupMeta = getFunnelGroupById(activeGroup);
  const activeFilterMeta = activeQuickFilter ? BOARD_QUICK_FILTERS[activeQuickFilter] : null;
  const hasAnyFilter = Boolean(
    q || activeStatusFilter || activeGroup || activeQuickFilter || activeTechId,
  );

  return (
    <>
      {/* Cabeçalho compacto */}
      <div className="flex shrink-0 flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BackButton />
            <div className="min-w-0">
              <h1 className="text-foreground truncate text-xl font-bold tracking-tight">
                Ordens de serviço
              </h1>
              <p className="text-muted hidden truncate text-xs sm:block">
                Acompanhe diagnósticos, orçamentos, faturamento e retirada na Assistência Técnica.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ViewToggle
              currentView={currentView}
              hasExplicitViewParam={hasExplicitViewParam}
              q={q}
              status={activeStatusFilter}
              grupo={activeGroup}
              filtro={activeQuickFilter}
              tecnico={activeTechId}
            />
            {canManageColumns && (
              <ColumnSettings
                activeStatuses={activeStatuses}
                hiddenStatuses={hiddenStatuses}
              />
            )}
            <Link
              href="/ordens-de-servico/nova"
              className="bg-primary hover:bg-primary-dark inline-flex h-9 items-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              Nova O.S.
            </Link>
          </div>
        </div>

        {/* Barra de busca e filtro preservando visualização */}
        <form
          method="GET"
          action="/ordens-de-servico"
          className="flex flex-wrap items-center gap-2"
        >
          <input type="hidden" name="view" value={currentView} />
          {activeGroup && <input type="hidden" name="grupo" value={activeGroup} />}
          {activeQuickFilter && <input type="hidden" name="filtro" value={activeQuickFilter} />}
          {activeTechId && <input type="hidden" name="tecnico" value={activeTechId} />}
          <div className="relative min-w-[220px] flex-1">
            <Search className="text-muted pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2" />
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder="Buscar por número, equipamento, IMEI, cliente ou CPF/CNPJ..."
              className="border-border bg-card text-foreground focus:border-primary h-9 w-full rounded-lg border pr-3 pl-8 text-xs outline-none"
            />
          </div>

          <select
            name="status"
            defaultValue={activeStatusFilter ?? ""}
            aria-label="Filtrar por status"
            className="border-border bg-card text-foreground focus:border-primary h-9 min-w-[180px] rounded-lg border px-2.5 text-xs outline-none"
          >
            <option value="">Todos os status</option>
            {activeStatuses.map((status) => (
              <option key={status.id} value={status.code}>
                {status.name}
              </option>
            ))}
          </select>

          <button
            type="submit"
            className="border-border bg-surface-elevated text-foreground hover:bg-accent h-9 rounded-lg border px-3 text-xs font-semibold transition-colors"
          >
            Filtrar
          </button>

          {hasAnyFilter && (
            <Link
              href={buildBoardHref({ view: currentView })}
              className="text-muted hover:text-foreground inline-flex h-9 items-center px-2 text-xs font-medium"
            >
              Limpar
            </Link>
          )}
        </form>

        {(activeGroupMeta || activeFilterMeta || activeTechId) && (
          <div className="flex flex-wrap items-center gap-2">
            {activeGroupMeta && (
              <Link
                href={buildBoardHref({
                  view: currentView,
                  q,
                  status: activeStatusFilter,
                  filtro: activeQuickFilter,
                  tecnico: activeTechId,
                })}
                className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
              >
                <span>Filtro: Grupo {activeGroupMeta.label}</span>
                <X className="h-3 w-3" aria-label="Remover filtro de grupo" />
              </Link>
            )}
            {activeFilterMeta && (
              <Link
                href={buildBoardHref({
                  view: currentView,
                  q,
                  status: activeStatusFilter,
                  grupo: activeGroup,
                  tecnico: activeTechId,
                })}
                className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
              >
                <span>Filtro: {activeFilterMeta.label}</span>
                <X className="h-3 w-3" aria-label="Remover filtro" />
              </Link>
            )}
            {activeTechId && (
              <Link
                href={buildBoardHref({
                  view: currentView,
                  q,
                  status: activeStatusFilter,
                  grupo: activeGroup,
                  filtro: activeQuickFilter,
                })}
                className="border-primary/30 bg-primary/10 text-primary hover:bg-primary/20 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors"
              >
                <span>
                  Filtro:{" "}
                  {activeTechId === "none"
                    ? "Sem técnico"
                    : `Técnico ${techProfile?.name ?? "selecionado"}`}
                </span>
                <X className="h-3 w-3" aria-label="Remover filtro de técnico" />
              </Link>
            )}
          </div>
        )}
      </div>

      {currentView === "list" && listData ? (
        <ServiceOrdersList
          orders={listData.orders}
          statuses={activeStatuses}
          total={listData.total}
          page={listData.page}
          q={q}
          statusFilter={activeStatusFilter}
          grupo={activeGroup}
          filtro={activeQuickFilter}
          tecnico={activeTechId}
        />
      ) : (
        <ServiceOrdersKanban
          statuses={visibleKanbanStatuses}
          initialOrders={kanbanData?.orders ?? []}
          initialTotalByStatus={kanbanData?.totalByStatus ?? {}}
          q={q}
          activeStatusFilter={activeStatusFilter}
          filtro={activeQuickFilter}
          tecnico={activeTechId}
        />
      )}
    </>
  );
}

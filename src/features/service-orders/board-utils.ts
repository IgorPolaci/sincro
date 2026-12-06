import type { ServiceOrderStatusColor } from "@/lib/validations/service-order";
import type { BoardQuickFilter, FunnelGroupId } from "./dashboard-config";

export const KANBAN_COLUMN_PAGE_SIZE = 40;
export const LIST_PAGE_SIZE = 25;

export const BOARD_VIEW_STORAGE_KEY = "sincro:os-board-view";

export type BoardViewMode = "kanban" | "list";

export const PROTECTED_STATUS_CODES = [] as const;

export const BLOCKED_BOARD_DROP_CODES = ["FATURADO", "ESTORNADO"] as const;

export type KanbanStatus = {
  id: string;
  code: string;
  name: string;
  color: string;
  position: number;
  is_final: boolean;
  active?: boolean;
};

export type KanbanOrder = {
  id: string;
  number: string;
  equipment_name: string;
  imei: string | null;
  total: number | string;
  created_at: string;
  status_id: string;
  status_code: string;
  status_entered_at: string;
  customer_name: string;
  customer_document: string | null;
  assigned_technician_id: string | null;
  assigned_technician_name: string | null;
  estimated_delivery_at?: string | null;
  pickup_scheduled_at?: string | null;
  is_warranty?: boolean;
};

export type StatusColorPaletteEntry = {
  label: string;
  dotClass: string;
  borderLeftClass: string;
  badgeClass: string;
  ringClass: string;
};

export const STATUS_COLOR_PALETTE: Record<ServiceOrderStatusColor, StatusColorPaletteEntry> = {
  slate: {
    label: "Cinza",
    dotClass: "bg-slate-400",
    borderLeftClass: "border-l-slate-400",
    badgeClass: "border-slate-500/30 bg-slate-500/15 text-slate-300",
    ringClass: "ring-slate-400/50",
  },
  blue: {
    label: "Azul",
    dotClass: "bg-blue-400",
    borderLeftClass: "border-l-blue-400",
    badgeClass: "border-blue-500/30 bg-blue-500/15 text-blue-300",
    ringClass: "ring-blue-400/50",
  },
  cyan: {
    label: "Ciano",
    dotClass: "bg-cyan-400",
    borderLeftClass: "border-l-cyan-400",
    badgeClass: "border-cyan-500/30 bg-cyan-500/15 text-cyan-300",
    ringClass: "ring-cyan-400/50",
  },
  emerald: {
    label: "Verde",
    dotClass: "bg-emerald-400",
    borderLeftClass: "border-l-emerald-400",
    badgeClass: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
    ringClass: "ring-emerald-400/50",
  },
  amber: {
    label: "Âmbar",
    dotClass: "bg-amber-400",
    borderLeftClass: "border-l-amber-400",
    badgeClass: "border-amber-500/30 bg-amber-500/15 text-amber-300",
    ringClass: "ring-amber-400/50",
  },
  orange: {
    label: "Laranja",
    dotClass: "bg-orange-400",
    borderLeftClass: "border-l-orange-400",
    badgeClass: "border-orange-500/30 bg-orange-500/15 text-orange-300",
    ringClass: "ring-orange-400/50",
  },
  red: {
    label: "Vermelho",
    dotClass: "bg-red-400",
    borderLeftClass: "border-l-red-400",
    badgeClass: "border-red-500/30 bg-red-500/15 text-red-300",
    ringClass: "ring-red-400/50",
  },
  violet: {
    label: "Violeta",
    dotClass: "bg-violet-400",
    borderLeftClass: "border-l-violet-400",
    badgeClass: "border-violet-500/30 bg-violet-500/15 text-violet-300",
    ringClass: "ring-violet-400/50",
  },
};

export function getStatusColorStyle(color: string): StatusColorPaletteEntry {
  const key = color as ServiceOrderStatusColor;
  return STATUS_COLOR_PALETTE[key] ?? STATUS_COLOR_PALETTE.slate;
}

export function isProtectedStatusCode(code: string): boolean {
  return (PROTECTED_STATUS_CODES as readonly string[]).includes(code);
}

export function isBlockedBoardTarget(code: string): boolean {
  return (BLOCKED_BOARD_DROP_CODES as readonly string[]).includes(code);
}

export function getInitials(name: string | null | undefined): string {
  const clean = (name ?? "").trim();
  if (!clean) return "--";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

export function slugifyStatusCode(name: string, existingCodes: Iterable<string> = []): string {
  const normalized = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  const base = (normalized || "STATUS").slice(0, 36);
  const used = new Set(existingCodes);
  let candidate = `CUSTOM_${base}`;
  let suffix = 2;

  while (used.has(candidate)) {
    candidate = `CUSTOM_${base.slice(0, 32)}_${suffix}`;
    suffix += 1;
  }

  return candidate;
}

export function hasDuplicateActiveStatusName(
  statuses: ReadonlyArray<Pick<KanbanStatus, "id" | "name" | "active">>,
  name: string,
  ignoreStatusId?: string | null,
): boolean {
  const target = name.trim().toLocaleLowerCase("pt-BR");
  if (!target) return false;
  return statuses.some(
    (status) =>
      status.active !== false &&
      status.id !== ignoreStatusId &&
      status.name.trim().toLocaleLowerCase("pt-BR") === target,
  );
}

export function reorderStatusIds(
  statusIds: ReadonlyArray<string>,
  fromIndex: number,
  toIndex: number,
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= statusIds.length ||
    toIndex >= statusIds.length ||
    fromIndex === toIndex
  ) {
    return [...statusIds];
  }

  const next = [...statusIds];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function sortOrdersForColumn<T extends Pick<KanbanOrder, "created_at">>(
  statusCode: string,
  orders: ReadonlyArray<T>,
): T[] {
  const copy = [...orders];
  if (statusCode === "AGUARDANDO_RETIRADA") {
    return copy.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
  }
  return copy.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export function groupOrdersByStatus(
  statuses: ReadonlyArray<Pick<KanbanStatus, "code">>,
  orders: ReadonlyArray<KanbanOrder>,
): Record<string, KanbanOrder[]> {
  const grouped: Record<string, KanbanOrder[]> = {};

  for (const status of statuses) {
    grouped[status.code] = [];
  }

  for (const order of orders) {
    if (!grouped[order.status_code]) {
      grouped[order.status_code] = [];
    }
    grouped[order.status_code].push(order);
  }

  for (const code of Object.keys(grouped)) {
    grouped[code] = sortOrdersForColumn(code, grouped[code]);
  }

  return grouped;
}

export function mergeUniqueOrders(
  current: ReadonlyArray<KanbanOrder>,
  incoming: ReadonlyArray<KanbanOrder>,
): KanbanOrder[] {
  const byId = new Map<string, KanbanOrder>();
  for (const item of current) {
    byId.set(item.id, item);
  }
  for (const item of incoming) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

export function resolveBoardView(
  searchParamView: string | undefined,
  storedView?: string | null,
): BoardViewMode {
  if (searchParamView === "list" || searchParamView === "kanban") {
    return searchParamView;
  }
  if (storedView === "list" || storedView === "kanban") {
    return storedView;
  }
  return "kanban";
}

export function buildBoardHref(params: {
  view?: BoardViewMode;
  q?: string;
  status?: string;
  grupo?: FunnelGroupId;
  filtro?: BoardQuickFilter;
  tecnico?: string;
  page?: number;
}): string {
  const search = new URLSearchParams();
  if (params.view) {
    search.set("view", params.view);
  }
  if (params.q && params.q.trim()) {
    search.set("q", params.q.trim());
  }
  if (params.status && params.status.trim()) {
    search.set("status", params.status.trim());
  }
  if (params.grupo) {
    search.set("grupo", params.grupo);
  }
  if (params.filtro) {
    search.set("filtro", params.filtro);
  }
  if (params.tecnico && params.tecnico.trim()) {
    search.set("tecnico", params.tecnico.trim());
  }
  if (params.page && params.page > 1) {
    search.set("page", String(params.page));
  }
  const query = search.toString();
  return query ? `/ordens-de-servico?${query}` : "/ordens-de-servico";
}

import type { BusinessUnitType, Permission } from "@/lib/permission-catalog";

export type PermissionRequirement = Permission | readonly Permission[];

export type MenuIconName =
  | "Headphones"
  | "Wrench"
  | "Activity"
  | "ClipboardList"
  | "Users"
  | "Warehouse"
  | "Package"
  | "ShoppingCart"
  | "BarChart3"
  | "ShieldCheck"
  | "Store"
  | "Settings"
  | "FileText";

export type MenuItemDef = {
  href: string;
  label: string;
  icon: MenuIconName;
  description?: string;
};

export type MenuGroupDef = {
  label: string;
  icon: MenuIconName;
  items: readonly MenuItemDef[];
};

export const ADMIN_USERS_HREF = "/admin/usuarios";

export const ASSISTANCE_MENU: readonly MenuGroupDef[] = [
  {
    label: "Atendimento",
    icon: "Headphones",
    items: [
      {
        href: "/ordens-de-servico",
        label: "Ordens de serviço",
        icon: "Wrench",
        description: "Entrada, execução e retirada",
      },
      {
        href: "/ordens-de-servico/nova",
        label: "Nova O.S.",
        icon: "ClipboardList",
        description: "Abrir atendimento técnico",
      },
      { href: "/clientes", label: "Clientes", icon: "Users", description: "Clientes da assistência" },
    ],
  },
  {
    label: "Operação",
    icon: "Warehouse",
    items: [
      { href: "/produtos", label: "Peças e produtos", icon: "Package" },
      { href: "/estoque", label: "Estoque", icon: "Warehouse" },
      { href: "/vendas", label: "Venda no balcão", icon: "ShoppingCart" },
      {
        href: "/recibos",
        label: "Recibos",
        icon: "FileText",
        description: "Venda de aparelhos e produtos",
      },
      {
        href: "/configuracoes/servicos",
        label: "Serviços e valores",
        icon: "Wrench",
        description: "Catálogo técnico de serviços para O.S.",
      },
    ],
  },
  {
    label: "Gestão",
    icon: "BarChart3",
    items: [
      { href: "/relatorios", label: "Relatórios", icon: "BarChart3" },
      {
        href: "/relatorios/assistencia",
        label: "Relatórios da assistência",
        icon: "BarChart3",
        description: "Pontualidade, etapas, garantia e margem",
      },
      {
        href: "/monitoramento",
        label: "Monitoramento",
        icon: "Activity",
        description: "Filas vivas e gargalos da bancada",
      },
      { href: "/auditoria", label: "Auditoria", icon: "ShieldCheck" },
    ],
  },
];

export const DELIVERY_MENU: readonly MenuGroupDef[] = [
  {
    label: "Pedidos",
    icon: "ClipboardList",
    items: [
      { href: "/pedidos", label: "Gestão de pedidos", icon: "ClipboardList", description: "Funil e histórico de vendas" },
      { href: "/vendas", label: "Venda no balcão", icon: "ShoppingCart", description: "PDV presencial da loja" },
      { href: "/clientes", label: "Clientes", icon: "Users", description: "Clientes da loja" },
    ],
  },
  {
    label: "Loja online",
    icon: "Store",
    items: [
      { href: "/ecommerce", label: "E-commerce", icon: "Store" },
      { href: "/ecommerce/produtos", label: "Catálogo online", icon: "Package" },
      { href: "/produtos", label: "Cadastro de produtos", icon: "Package" },
      { href: "/delivery/configuracoes", label: "Entrega e cupons", icon: "Settings" },
    ],
  },
  {
    label: "Gestão",
    icon: "BarChart3",
    items: [
      { href: "/estoque", label: "Estoque", icon: "Warehouse" },
      { href: "/relatorios", label: "Relatórios", icon: "BarChart3" },
      { href: "/auditoria", label: "Auditoria", icon: "ShieldCheck" },
    ],
  },
];

/** Mapa único de rota/prefixo -> permissão exigida, usado pelo menu e pelas guardas de página/API. */
export const ROUTE_PERMISSIONS: Readonly<Record<string, PermissionRequirement>> = {
  "/admin/usuarios": "user.manage",
  "/admin": "user.manage",
  "/ordens-de-servico/nova": "service_order.create",
  "/ordens-de-servico": "service_order.view",
  "/monitoramento": "monitoring.view",
  "/tv": "monitoring.view",
  "/clientes/novo": "customer.create",
  "/clientes/editar": "customer.update",
  "/clientes": "customer.view",
  "/produtos/novo": "product.create",
  "/produtos": "product.view",
  "/estoque/movimentacao": ["inventory.entry", "inventory.adjust"],
  "/estoque/transferencia": "inventory.adjust",
  "/estoque": "inventory.view",
  "/orcamentos/novo": "quote.create",
  "/orcamentos": "quote.view",
  "/vendas/nova": "sale.create",
  "/vendas": "sale.view",
  "/recibos/novo": "receipt.create",
  "/recibos": "receipt.view",
  "/pedidos": "delivery.view",
  "/ecommerce/produtos/novo": ["ecommerce.manage", "product.create"],
  "/ecommerce/produtos": "ecommerce.manage",
  "/ecommerce": "ecommerce.manage",
  "/delivery/configuracoes": "delivery_settings.manage",
  "/caixa": "cash.view",
  "/financeiro/fluxo-de-caixa": ["finance.view", "cash.view"],
  "/financeiro": "finance.view",
  "/relatorios/assistencia": "report.view",
  "/relatorios": "report.view",
  "/api/relatorios/assistencia/recibos.csv": "report.view",
  "/api/relatorios/assistencia": "report.view",
  "/api/relatorios/vendas.csv": "report.view",
  "/api/assistencia/retiradas.csv": "report.view",
  "/auditoria": "audit.view",
  "/configuracoes/servicos": "service_catalog.manage",
  "/configuracoes/usuarios": "user.manage",
  "/configuracoes": "settings.manage",
  "/usuarios": "user.manage",
  "/fornecedores": "product.view",
};

const ASSISTANCE_ONLY_ROUTE_PREFIXES = [
  "/ordens-de-servico",
  "/monitoramento",
  "/tv",
  "/recibos",
  "/relatorios/assistencia",
  "/configuracoes/servicos",
  "/api/relatorios/assistencia",
  "/api/assistencia",
] as const;

const DELIVERY_ONLY_ROUTE_PREFIXES = [
  "/pedidos",
  "/ecommerce",
  "/delivery",
] as const;

const SORTED_ROUTE_PREFIXES = Object.keys(ROUTE_PERMISSIONS).sort((a, b) => b.length - a.length);

function normalizePathname(pathname: string): string {
  const withoutQuery = pathname.split("?")[0]?.split("#")[0] ?? "/";
  if (withoutQuery.length > 1 && withoutQuery.endsWith("/")) {
    return withoutQuery.slice(0, -1);
  }
  return withoutQuery || "/";
}

function toPermissionSet(granted: ReadonlySet<Permission> | readonly Permission[]): ReadonlySet<Permission> {
  return granted instanceof Set ? granted : new Set(granted);
}

export function isRouteAllowedForUnitType(pathname: string, unitType: BusinessUnitType): boolean {
  const normalized = normalizePathname(pathname);
  if (unitType === "STORE_DELIVERY") {
    return !ASSISTANCE_ONLY_ROUTE_PREFIXES.some(
      (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
    );
  }
  return !DELIVERY_ONLY_ROUTE_PREFIXES.some(
    (prefix) => normalized === prefix || normalized.startsWith(`${prefix}/`),
  );
}

export function hasPermissionRequirement(
  granted: ReadonlySet<Permission> | readonly Permission[],
  requirement: PermissionRequirement,
): boolean {
  const grantedSet = toPermissionSet(granted);
  if (typeof requirement === "string") {
    return grantedSet.has(requirement);
  }
  return requirement.some((permission) => grantedSet.has(permission));
}

export function getRequiredPermissionForRoute(pathname: string): PermissionRequirement | null {
  const normalized = normalizePathname(pathname);
  if (normalized === "/" || normalized === "/dashboard") {
    return null;
  }

  for (const prefix of SORTED_ROUTE_PREFIXES) {
    if (normalized === prefix || normalized.startsWith(`${prefix}/`)) {
      return ROUTE_PERMISSIONS[prefix];
    }
  }

  return null;
}

export function canAccessRoute(
  pathname: string,
  granted: ReadonlySet<Permission> | readonly Permission[],
  unitType?: BusinessUnitType,
): boolean {
  if (unitType && !isRouteAllowedForUnitType(pathname, unitType)) {
    return false;
  }
  const normalized = normalizePathname(pathname);
  if (normalized === "/ecommerce/produtos/novo" || normalized.startsWith("/ecommerce/produtos/novo/")) {
    const grantedSet = toPermissionSet(granted);
    return grantedSet.has("ecommerce.manage") && grantedSet.has("product.create");
  }
  const requirement = getRequiredPermissionForRoute(pathname);
  if (requirement === null) {
    return true;
  }
  return hasPermissionRequirement(granted, requirement);
}

export function filterMenuGroups<T extends { items: readonly { href: string }[] }>(
  groups: readonly T[],
  granted: ReadonlySet<Permission> | readonly Permission[],
): T[] {
  const grantedSet = toPermissionSet(granted);
  const filtered: T[] = [];

  for (const group of groups) {
    const visibleItems = group.items.filter((item) => canAccessRoute(item.href, grantedSet));
    if (visibleItems.length > 0) {
      filtered.push({ ...group, items: visibleItems });
    }
  }

  return filtered;
}

export function getFirstAllowedRoute(
  unitType: BusinessUnitType,
  granted: ReadonlySet<Permission> | readonly Permission[],
): string | null {
  const groups = unitType === "STORE_DELIVERY" ? DELIVERY_MENU : ASSISTANCE_MENU;
  const visible = filterMenuGroups(groups, granted);
  return visible[0]?.items[0]?.href ?? null;
}

export function hasDashboardWidgetsAccess(
  unitType: BusinessUnitType,
  granted: ReadonlySet<Permission> | readonly Permission[],
): boolean {
  const grantedSet = toPermissionSet(granted);
  if (unitType === "STORE_DELIVERY") {
    return (
      grantedSet.has("delivery.view") ||
      grantedSet.has("finance.view") ||
      grantedSet.has("report.view") ||
      grantedSet.has("audit.view")
    );
  }
  return (
    grantedSet.has("service_order.view") ||
    grantedSet.has("finance.view") ||
    grantedSet.has("report.view")
  );
}

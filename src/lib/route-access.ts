import type { Permission } from "@/lib/permission-catalog";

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

export const HEADER_SETTINGS_HREF = "/configuracoes";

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
  "/ordens-de-servico/nova": "service_order.create",
  "/ordens-de-servico": "service_order.view",
  "/monitoramento": "service_order.view",
  "/tv": "service_order.view",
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
  "/ecommerce/produtos": "delivery.manage",
  "/ecommerce": "delivery.manage",
  "/delivery/configuracoes": "delivery.manage",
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
): boolean {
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

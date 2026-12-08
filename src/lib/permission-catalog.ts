/** Códigos de permissão alinhados à tabela `public.permissions` do banco. */
export const permissions = [
  "customer.view",
  "customer.create",
  "customer.update",
  "customer.delete",
  "product.view",
  "product.create",
  "product.update",
  "product.delete",
  "product.view_cost",
  "inventory.view",
  "inventory.entry",
  "inventory.adjust",
  "quote.view",
  "quote.create",
  "quote.update",
  "sale.view",
  "sale.create",
  "sale.cancel",
  "cash.view",
  "cash.manage",
  "finance.view",
  "finance.manage",
  "report.view",
  "audit.view",
  "settings.manage",
  "user.manage",
  "service_catalog.manage",
  "service_order.view",
  "service_order.create",
  "service_order.update",
  "service_order.cancel",
  "service_order.secret.view",
  "delivery.view",
  "delivery.manage",
  "receipt.view",
  "receipt.create",
  "receipt.cancel",
] as const;

export type Permission = (typeof permissions)[number];

const PERMISSION_SET: ReadonlySet<string> = new Set(permissions);

export function isPermission(value: string): value is Permission {
  return PERMISSION_SET.has(value);
}

export const SYSTEM_ROLE_CODES = ["ADMIN", "ATENDENTE", "TECNICO"] as const;

export type SystemRoleCode = (typeof SYSTEM_ROLE_CODES)[number];

export const ROLE_LABELS: Record<SystemRoleCode, string> = {
  ADMIN: "Administrador",
  ATENDENTE: "Atendente",
  TECNICO: "Técnico",
};

export const ADMIN_ONLY_PERMISSIONS = ["user.manage", "settings.manage"] as const satisfies readonly Permission[];

const ADMIN_ONLY_SET: ReadonlySet<Permission> = new Set(ADMIN_ONLY_PERMISSIONS);

export const ROLE_DEFAULT_PERMISSIONS: Record<SystemRoleCode, readonly Permission[]> = {
  ADMIN: permissions,
  ATENDENTE: [
    "customer.view",
    "customer.create",
    "customer.update",
    "service_order.view",
    "service_order.create",
    "service_order.update",
    "service_order.secret.view",
    "product.view",
    "inventory.view",
    "quote.view",
    "quote.create",
    "quote.update",
    "sale.view",
    "sale.create",
    "delivery.view",
    "receipt.view",
    "receipt.create",
  ],
  TECNICO: [
    "customer.view",
    "service_order.view",
    "service_order.update",
    "service_order.secret.view",
    "product.view",
    "inventory.view",
  ],
};

export type PermissionOverrideInput = {
  code: Permission;
  granted: boolean;
};

/**
 * Calcula as permissões efetivas de um usuário a partir do perfil e overrides,
 * espelhando exatamente as regras da função SQL `has_permission` / `my_permissions`.
 */
export function computeEffectivePermissions(input: {
  roleCode?: string | null;
  rolePermissions?: readonly Permission[];
  overrides?: readonly PermissionOverrideInput[];
  isAdmin?: boolean;
}): Permission[] {
  const admin = input.isAdmin === true || input.roleCode === "ADMIN";
  if (admin) {
    return [...permissions];
  }

  const basePermissions: readonly Permission[] =
    input.rolePermissions ??
    (input.roleCode && input.roleCode in ROLE_DEFAULT_PERMISSIONS
      ? ROLE_DEFAULT_PERMISSIONS[input.roleCode as SystemRoleCode]
      : []);

  const effective = new Set<Permission>(basePermissions);

  for (const override of input.overrides ?? []) {
    if (ADMIN_ONLY_SET.has(override.code)) {
      continue;
    }
    if (override.granted) {
      effective.add(override.code);
    } else {
      effective.delete(override.code);
    }
  }

  for (const restricted of ADMIN_ONLY_PERMISSIONS) {
    effective.delete(restricted);
  }

  return permissions.filter((code) => effective.has(code));
}

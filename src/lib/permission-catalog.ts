export type BusinessUnitType = "TECHNICAL_ASSISTANCE" | "STORE_DELIVERY";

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
  "monitoring.view",
  "delivery.view",
  "delivery.manage",
  "ecommerce.manage",
  "delivery_settings.manage",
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

export const OPERATIONAL_ROLE_CODES = ["GERENTE", "ATENDENTE", "TECNICO"] as const;
export type OperationalRoleCode = (typeof OPERATIONAL_ROLE_CODES)[number];

export const LEGACY_OPERATIONAL_ROLE_CODES = ["VENDEDOR", "ESTOQUISTA", "FINANCEIRO"] as const;
export type AnyOperationalRoleCode = OperationalRoleCode | (typeof LEGACY_OPERATIONAL_ROLE_CODES)[number];

export const ROLE_LABELS: Record<SystemRoleCode, string> = {
  ADMIN: "Administrador",
  ATENDENTE: "Atendente",
  TECNICO: "Técnico",
};

export const OPERATIONAL_ROLE_LABELS: Record<AnyOperationalRoleCode, string> = {
  GERENTE: "Gestor da loja",
  ATENDENTE: "Atendente",
  TECNICO: "Técnico",
  VENDEDOR: "Vendedor (legado)",
  ESTOQUISTA: "Estoquista (legado)",
  FINANCEIRO: "Financeiro (legado)",
};

export const ADMIN_ONLY_PERMISSIONS = ["user.manage", "settings.manage"] as const satisfies readonly Permission[];
const ADMIN_ONLY_SET: ReadonlySet<Permission> = new Set(ADMIN_ONLY_PERMISSIONS);

const ASSISTANCE_ONLY_SET: ReadonlySet<Permission> = new Set<Permission>([
  "service_order.view",
  "service_order.create",
  "service_order.update",
  "service_order.cancel",
  "service_order.secret.view",
  "service_catalog.manage",
  "monitoring.view",
  "receipt.view",
  "receipt.create",
  "receipt.cancel",
]);

const DELIVERY_ONLY_SET: ReadonlySet<Permission> = new Set<Permission>([
  "delivery.view",
  "delivery.manage",
  "ecommerce.manage",
  "delivery_settings.manage",
]);

export function isPermissionApplicableToUnit(code: Permission, unitType: BusinessUnitType): boolean {
  if (ADMIN_ONLY_SET.has(code)) return false;
  if (ASSISTANCE_ONLY_SET.has(code)) return unitType === "TECHNICAL_ASSISTANCE";
  if (DELIVERY_ONLY_SET.has(code)) return unitType === "STORE_DELIVERY";
  return true;
}

export function getAvailableRolesForUnit(unitType: BusinessUnitType): OperationalRoleCode[] {
  return unitType === "TECHNICAL_ASSISTANCE"
    ? ["GERENTE", "ATENDENTE", "TECNICO"]
    : ["GERENTE", "ATENDENTE"];
}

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
    "monitoring.view",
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
    "monitoring.view",
    "product.view",
    "inventory.view",
  ],
};

const LEGACY_ROLE_PERMISSIONS: Record<string, readonly Permission[]> = {
  GERENTE: permissions.filter((code) => !ADMIN_ONLY_SET.has(code)),
  VENDEDOR: [
    "customer.view",
    "customer.create",
    "customer.update",
    "product.view",
    "inventory.view",
    "quote.view",
    "quote.create",
    "quote.update",
    "sale.view",
    "sale.create",
  ],
  ESTOQUISTA: [
    "product.view",
    "product.create",
    "product.update",
    "product.delete",
    "product.view_cost",
    "inventory.view",
    "inventory.entry",
    "inventory.adjust",
  ],
  FINANCEIRO: ["customer.view", "sale.view", "finance.view", "finance.manage", "report.view"],
};

export function getDefaultPermissionsForStoreRole(
  roleCode: string,
  unitType: BusinessUnitType,
): Permission[] {
  const base: readonly Permission[] =
    roleCode === "ATENDENTE" || roleCode === "TECNICO"
      ? ROLE_DEFAULT_PERMISSIONS[roleCode]
      : roleCode in LEGACY_ROLE_PERMISSIONS
        ? LEGACY_ROLE_PERMISSIONS[roleCode]
        : ROLE_DEFAULT_PERMISSIONS.ATENDENTE;

  return base.filter((code) => isPermissionApplicableToUnit(code, unitType));
}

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
  unitType?: BusinessUnitType;
  rolePermissions?: readonly Permission[];
  overrides?: readonly PermissionOverrideInput[];
  isAdmin?: boolean;
}): Permission[] {
  const admin = input.isAdmin === true || input.roleCode === "ADMIN";
  if (admin) {
    return input.unitType
      ? permissions.filter((code) => isPermissionApplicableToUnit(code, input.unitType!))
      : [...permissions];
  }

  const basePermissions: readonly Permission[] = input.rolePermissions
    ? input.rolePermissions
    : input.unitType && input.roleCode
      ? getDefaultPermissionsForStoreRole(input.roleCode, input.unitType)
      : input.roleCode && input.roleCode in ROLE_DEFAULT_PERMISSIONS
        ? ROLE_DEFAULT_PERMISSIONS[input.roleCode as SystemRoleCode]
        : input.roleCode && input.roleCode in LEGACY_ROLE_PERMISSIONS
          ? LEGACY_ROLE_PERMISSIONS[input.roleCode]
          : [];

  const effective = new Set<Permission>(basePermissions);

  for (const override of input.overrides ?? []) {
    if (ADMIN_ONLY_SET.has(override.code)) {
      continue;
    }
    if (input.unitType && !isPermissionApplicableToUnit(override.code, input.unitType)) {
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

  return permissions.filter(
    (code) => effective.has(code) && (!input.unitType || isPermissionApplicableToUnit(code, input.unitType)),
  );
}

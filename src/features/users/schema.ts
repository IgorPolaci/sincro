import { z } from "zod";
import {
  ADMIN_ONLY_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  SYSTEM_ROLE_CODES,
  isPermission,
  permissions,
  type Permission,
  type SystemRoleCode,
} from "@/lib/permission-catalog";

export const userRoleSchema = z.enum(SYSTEM_ROLE_CODES, {
  error: "Selecione um perfil válido.",
});

export const strongPasswordSchema = z
  .string()
  .min(10, "A senha deve ter ao menos 10 caracteres.")
  .max(128, "A senha deve ter no máximo 128 caracteres.")
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    message: "A senha deve conter pelo menos uma letra e um número.",
  });

export const permissionOverridesSchema = z
  .record(z.string(), z.boolean())
  .refine((record) => Object.keys(record).every((key) => isPermission(key)), {
    message: "Código de permissão inválido.",
  });

export const createUserSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome completo.").max(120, "Nome muito longo."),
  email: z.string().trim().toLowerCase().pipe(z.email("Informe um e-mail válido.")),
  phone: z.string().trim().max(40, "Telefone muito longo.").optional().default(""),
  roleCode: userRoleSchema,
  unitIds: z.array(z.uuid("Ambiente inválido.")).min(1, "Selecione ao menos um ambiente operacional."),
  overrides: permissionOverridesSchema.default({}),
  password: strongPasswordSchema,
  mustChangePassword: z.boolean().default(true),
});

export const updateUserSchema = z.object({
  profileId: z.uuid("Usuário inválido."),
  name: z.string().trim().min(2, "Informe o nome completo.").max(120, "Nome muito longo."),
  email: z.string().trim().toLowerCase().pipe(z.email("Informe um e-mail válido.")),
  phone: z.string().trim().max(40, "Telefone muito longo.").optional().default(""),
  roleCode: userRoleSchema,
  unitIds: z.array(z.uuid("Ambiente inválido.")).min(1, "Selecione ao menos um ambiente operacional."),
  overrides: permissionOverridesSchema.default({}),
});

export const changePasswordSchema = z
  .object({
    profileId: z.uuid("Usuário inválido."),
    password: strongPasswordSchema,
    confirmation: z.string().min(1, "Confirme a nova senha."),
    mustChangePassword: z.boolean().default(true),
  })
  .refine((data) => data.password === data.confirmation, {
    message: "As senhas não conferem.",
    path: ["confirmation"],
  });

export const toggleUserStatusSchema = z.object({
  profileId: z.uuid("Usuário inválido."),
  active: z.boolean(),
});

export const archiveUserSchema = z.object({
  profileId: z.uuid("Usuário inválido."),
  archived: z.boolean(),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export type PermissionMatrixItem = {
  id: string;
  label: string;
  description: string;
  route: string;
  primaryCode: Permission;
  codes: readonly Permission[];
  adminOnly?: boolean;
};

export type PermissionMatrixGroup = {
  id: string;
  label: string;
  items: readonly PermissionMatrixItem[];
};

/** Mapeamento explícito item da matriz -> rota do route-access e códigos de permissão do banco. */
export const PERMISSION_MATRIX_GROUPS: readonly PermissionMatrixGroup[] = [
  {
    id: "atendimento",
    label: "Atendimento",
    items: [
      {
        id: "service_orders",
        label: "Ordens de serviço",
        description: "Visualizar, atualizar e acessar senha do aparelho",
        route: "/ordens-de-servico",
        primaryCode: "service_order.view",
        codes: ["service_order.view", "service_order.update", "service_order.secret.view"],
      },
      {
        id: "new_service_order",
        label: "Nova O.S.",
        description: "Abrir novos atendimentos técnicos",
        route: "/ordens-de-servico/nova",
        primaryCode: "service_order.create",
        codes: ["service_order.create"],
      },
      {
        id: "customers",
        label: "Clientes",
        description: "Consultar, cadastrar e editar clientes",
        route: "/clientes",
        primaryCode: "customer.view",
        codes: ["customer.view", "customer.create", "customer.update"],
      },
    ],
  },
  {
    id: "operacao",
    label: "Operação",
    items: [
      {
        id: "products",
        label: "Peças e produtos",
        description: "Consultar catálogo de peças e produtos",
        route: "/produtos",
        primaryCode: "product.view",
        codes: ["product.view"],
      },
      {
        id: "inventory",
        label: "Estoque",
        description: "Visualizar saldos e movimentações",
        route: "/estoque",
        primaryCode: "inventory.view",
        codes: ["inventory.view"],
      },
      {
        id: "sales",
        label: "Venda no balcão",
        description: "Consultar vendas e registrar novas vendas no PDV",
        route: "/vendas",
        primaryCode: "sale.view",
        codes: ["sale.view", "sale.create"],
      },
      {
        id: "receipts",
        label: "Recibos de venda",
        description: "Consultar, emitir e cancelar recibos de aparelhos e produtos",
        route: "/recibos",
        primaryCode: "receipt.view",
        codes: ["receipt.view", "receipt.create", "receipt.cancel"],
      },
      {
        id: "cash",
        label: "Caixa",
        description: "Visualizar e operar sessões de caixa",
        route: "/caixa",
        primaryCode: "cash.view",
        codes: ["cash.view", "cash.manage"],
      },
    ],
  },
  {
    id: "gestao",
    label: "Gestão",
    items: [
      {
        id: "finance",
        label: "Financeiro",
        description: "Contas, faturamento de O.S. e estornos",
        route: "/financeiro",
        primaryCode: "finance.view",
        codes: ["finance.view", "finance.manage"],
      },
      {
        id: "reports",
        label: "Relatórios",
        description: "Indicadores gerenciais e exportação CSV",
        route: "/relatorios",
        primaryCode: "report.view",
        codes: ["report.view"],
      },
      {
        id: "audit",
        label: "Auditoria",
        description: "Histórico imutável de ações relevantes",
        route: "/auditoria",
        primaryCode: "audit.view",
        codes: ["audit.view"],
      },
    ],
  },
  {
    id: "configuracoes",
    label: "Configurações",
    items: [
      {
        id: "settings",
        label: "Configurações",
        description: "Configurações gerais, lixeira, importação e usuários (exclusivo Administrador)",
        route: "/configuracoes",
        primaryCode: "settings.manage",
        codes: ["settings.manage", "user.manage"],
        adminOnly: true,
      },
    ],
  },
  {
    id: "delivery",
    label: "Loja e Delivery",
    items: [
      {
        id: "orders",
        label: "Pedidos",
        description: "Acompanhar funil e histórico de pedidos online",
        route: "/pedidos",
        primaryCode: "delivery.view",
        codes: ["delivery.view"],
      },
      {
        id: "ecommerce",
        label: "E-commerce/Catálogo",
        description: "Gerenciar loja online e catálogo publicado",
        route: "/ecommerce",
        primaryCode: "delivery.manage",
        codes: ["delivery.manage"],
      },
      {
        id: "delivery_settings",
        label: "Entrega e cupons",
        description: "Regiões de entrega, horários e cupons",
        route: "/delivery/configuracoes",
        primaryCode: "delivery.manage",
        codes: ["delivery.manage"],
      },
    ],
  },
];

const ADMIN_ONLY_SET: ReadonlySet<Permission> = new Set(ADMIN_ONLY_PERMISSIONS);

/**
 * Calcula apenas as diferenças entre as permissões efetivas selecionadas e o padrão do perfil.
 * Retorna objeto vazio para ADMIN e nunca emite overrides para `user.manage`/`settings.manage`.
 */
export function computePermissionOverrides(
  roleCode: SystemRoleCode,
  effectivePermissions: ReadonlySet<Permission> | readonly Permission[],
): Record<string, boolean> {
  if (roleCode === "ADMIN") {
    return {};
  }

  const defaultSet = new Set<Permission>(ROLE_DEFAULT_PERMISSIONS[roleCode]);
  const effectiveSet =
    effectivePermissions instanceof Set ? effectivePermissions : new Set<Permission>(effectivePermissions);

  const overrides: Record<string, boolean> = {};
  for (const code of permissions) {
    if (ADMIN_ONLY_SET.has(code)) {
      continue;
    }
    const desired = effectiveSet.has(code);
    const baseline = defaultSet.has(code);
    if (desired !== baseline) {
      overrides[code] = desired;
    }
  }

  return overrides;
}

/** Gera senha forte aleatória com maiúscula, minúscula, dígito e símbolo. */
export function generateStrongPassword(length = 14): string {
  const safeLength = Math.max(12, length);
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%&*_-";
  const all = upper + lower + digits + symbols;

  const pick = (charset: string): string => {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return charset[buf[0] % charset.length] ?? charset[0];
  };

  const chars = [pick(upper), pick(lower), pick(digits), pick(symbols)];
  while (chars.length < safeLength) {
    chars.push(pick(all));
  }

  for (let i = chars.length - 1; i > 0; i -= 1) {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    const j = buf[0] % (i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }

  return chars.join("");
}

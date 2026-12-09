import { z } from "zod";
import {
  OPERATIONAL_ROLE_CODES,
  LEGACY_OPERATIONAL_ROLE_CODES,
  OPERATIONAL_ROLE_LABELS,
  getAvailableRolesForUnit,
  getDefaultPermissionsForStoreRole,
  isPermission,
  isPermissionApplicableToUnit,
  type AnyOperationalRoleCode,
  type BusinessUnitType,
  type Permission,
} from "@/lib/permission-catalog";

export const STORE_ROLE_VALUES = [
  ...OPERATIONAL_ROLE_CODES,
  ...LEGACY_OPERATIONAL_ROLE_CODES,
] as const;

export const storeRoleSchema = z.enum(STORE_ROLE_VALUES);

export {
  OPERATIONAL_ROLE_CODES,
  OPERATIONAL_ROLE_LABELS,
  getAvailableRolesForUnit,
  getDefaultPermissionsForStoreRole,
  isPermissionApplicableToUnit,
  type AnyOperationalRoleCode,
  type BusinessUnitType,
  type Permission,
};

export interface PermissionItemDef {
  code: Permission;
  label: string;
  description: string;
}

export interface StoreModuleDef {
  key: string;
  title: string;
  description: string;
  items: readonly PermissionItemDef[];
}

export const STORE_MODULE_CATALOG: Record<BusinessUnitType, readonly StoreModuleDef[]> = {
  TECHNICAL_ASSISTANCE: [
    {
      key: "service_orders",
      title: "Ordens de serviço",
      description: "Atendimentos técnicos, histórico, encerramento e dados confidenciais da bancada.",
      items: [
        { code: "service_order.view", label: "Visualizar", description: "Consultar ordens de serviço" },
        { code: "service_order.create", label: "Abrir O.S.", description: "Registrar novo atendimento" },
        { code: "service_order.update", label: "Editar e avançar", description: "Atualizar laudo e etapas" },
        { code: "service_order.cancel", label: "Cancelar", description: "Cancelar ou estornar O.S." },
        { code: "service_order.secret.view", label: "Senha/padrão", description: "Ver senha de desbloqueio" },
      ],
    },
    {
      key: "monitoring",
      title: "Monitoramento e TV",
      description: "Painel operacional e modo TV da fila de bancada.",
      items: [
        { code: "monitoring.view", label: "Acessar monitoramento", description: "Painel ao vivo e modo TV" },
      ],
    },
    {
      key: "service_catalog",
      title: "Serviços e valores",
      description: "Catálogo padronizado de serviços e preços de assistência técnica.",
      items: [
        { code: "service_catalog.manage", label: "Gerenciar catálogo", description: "Criar e editar serviços" },
      ],
    },
    {
      key: "receipts",
      title: "Recibos",
      description: "Emissão e controle de recibos de atendimento.",
      items: [
        { code: "receipt.view", label: "Visualizar", description: "Consultar recibos emitidos" },
        { code: "receipt.create", label: "Emitir", description: "Gerar novo recibo" },
        { code: "receipt.cancel", label: "Cancelar", description: "Anular recibo existente" },
      ],
    },
    {
      key: "customers",
      title: "Clientes",
      description: "Cadastro e consulta de clientes da unidade.",
      items: [
        { code: "customer.view", label: "Visualizar", description: "Consultar cadastro de clientes" },
        { code: "customer.create", label: "Cadastrar", description: "Adicionar novos clientes" },
        { code: "customer.update", label: "Editar", description: "Atualizar dados cadastrais" },
        { code: "customer.delete", label: "Arquivar", description: "Inativar registro de cliente" },
      ],
    },
    {
      key: "products",
      title: "Peças e produtos",
      description: "Catálogo de peças de reposição e produtos da assistência.",
      items: [
        { code: "product.view", label: "Visualizar", description: "Consultar itens do catálogo" },
        { code: "product.create", label: "Cadastrar", description: "Adicionar peças e produtos" },
        { code: "product.update", label: "Editar", description: "Atualizar descrições e preços" },
        { code: "product.delete", label: "Arquivar", description: "Inativar itens sem histórico ativo" },
        { code: "product.view_cost", label: "Ver custo", description: "Visualizar preço de compra e margem" },
      ],
    },
    {
      key: "inventory",
      title: "Estoque",
      description: "Saldos, entradas e ajustes de peças e produtos.",
      items: [
        { code: "inventory.view", label: "Visualizar saldos", description: "Consultar posição de estoque" },
        { code: "inventory.entry", label: "Registrar entrada", description: "Lançar compras e reposições" },
        { code: "inventory.adjust", label: "Ajustar saldo", description: "Corrigir inventário manualmente" },
      ],
    },
    {
      key: "quotes_sales",
      title: "Orçamentos e balcão",
      description: "Propostas comerciais e vendas rápidas no balcão.",
      items: [
        { code: "quote.view", label: "Ver orçamentos", description: "Consultar propostas emitidas" },
        { code: "quote.create", label: "Criar orçamento", description: "Elaborar nova proposta" },
        { code: "quote.update", label: "Editar orçamento", description: "Alterar proposta ou status" },
        { code: "sale.view", label: "Ver vendas", description: "Consultar vendas no balcão" },
        { code: "sale.create", label: "Registrar venda", description: "Concluir venda no balcão" },
        { code: "sale.cancel", label: "Cancelar venda", description: "Estornar venda concluída" },
      ],
    },
    {
      key: "finance",
      title: "Caixa e financeiro",
      description: "Turnos de caixa, contas e movimentação financeira.",
      items: [
        { code: "cash.view", label: "Ver caixa", description: "Consultar sessões e lançamentos" },
        { code: "cash.manage", label: "Operar caixa", description: "Abrir, fechar, sangria e reforço" },
        { code: "finance.view", label: "Ver financeiro", description: "Contas a pagar, receber e fluxo" },
        { code: "finance.manage", label: "Gerenciar contas", description: "Baixar e lançar títulos" },
      ],
    },
    {
      key: "reports_audit",
      title: "Relatórios e auditoria",
      description: "Indicadores gerenciais e trilha de auditoria.",
      items: [
        { code: "report.view", label: "Ver relatórios", description: "Indicadores e exportações" },
        { code: "audit.view", label: "Ver auditoria", description: "Consultar eventos críticos" },
      ],
    },
  ],
  STORE_DELIVERY: [
    {
      key: "delivery_orders",
      title: "Pedidos online",
      description: "Recebimento, preparo e mudança de status dos pedidos do site.",
      items: [
        { code: "delivery.view", label: "Visualizar pedidos", description: "Acompanhar fila e histórico" },
        { code: "delivery.manage", label: "Operar pedidos", description: "Avançar etapas e cancelar pedidos" },
      ],
    },
    {
      key: "ecommerce",
      title: "E-commerce e catálogo",
      description: "Vitrine online, anúncios, destaques, SEO e estoque publicado.",
      items: [
        { code: "ecommerce.manage", label: "Gerenciar loja online", description: "Publicar, editar e destacar itens" },
      ],
    },
    {
      key: "delivery_settings",
      title: "Entrega, horários e cupons",
      description: "Zonas de entrega, taxas, funcionamento e cupons promocionais.",
      items: [
        {
          code: "delivery_settings.manage",
          label: "Configurar delivery",
          description: "Editar horários, taxas e cupons",
        },
      ],
    },
    {
      key: "sales_pos",
      title: "Venda no balcão (PDV)",
      description: "Atendimento presencial, vendas diretas e orçamentos na loja.",
      items: [
        { code: "sale.view", label: "Ver vendas", description: "Consultar vendas presenciais" },
        { code: "sale.create", label: "Vender no PDV", description: "Registrar venda no balcão" },
        { code: "sale.cancel", label: "Cancelar venda", description: "Estornar venda presencial" },
        { code: "quote.view", label: "Ver orçamentos", description: "Consultar orçamentos da loja" },
        { code: "quote.create", label: "Criar orçamento", description: "Emitir novo orçamento" },
        { code: "quote.update", label: "Editar orçamento", description: "Atualizar orçamento existente" },
      ],
    },
    {
      key: "customers",
      title: "Clientes",
      description: "Base de clientes e endereços da loja.",
      items: [
        { code: "customer.view", label: "Visualizar", description: "Consultar cadastro de clientes" },
        { code: "customer.create", label: "Cadastrar", description: "Adicionar novos clientes" },
        { code: "customer.update", label: "Editar", description: "Atualizar dados cadastrais" },
        { code: "customer.delete", label: "Arquivar", description: "Inativar registro de cliente" },
      ],
    },
    {
      key: "products",
      title: "Produtos",
      description: "Cadastro interno de produtos, preços e códigos de barras.",
      items: [
        { code: "product.view", label: "Visualizar", description: "Consultar catálogo de produtos" },
        { code: "product.create", label: "Cadastrar", description: "Criar novos produtos" },
        { code: "product.update", label: "Editar", description: "Alterar dados e preços" },
        { code: "product.delete", label: "Arquivar", description: "Inativar produtos sem pendências" },
        { code: "product.view_cost", label: "Ver custo", description: "Visualizar custo e margem" },
      ],
    },
    {
      key: "inventory",
      title: "Estoque da loja",
      description: "Saldos, entradas e movimentações da loja.",
      items: [
        { code: "inventory.view", label: "Visualizar saldos", description: "Consultar posição de estoque" },
        { code: "inventory.entry", label: "Registrar entrada", description: "Lançar entradas e reposições" },
        { code: "inventory.adjust", label: "Ajustar saldo", description: "Corrigir inventário da loja" },
      ],
    },
    {
      key: "finance",
      title: "Caixa e financeiro",
      description: "Caixa da loja, faturamento e contas.",
      items: [
        { code: "cash.view", label: "Ver caixa", description: "Consultar sessões de caixa" },
        { code: "cash.manage", label: "Operar caixa", description: "Abrir, fechar e movimentar caixa" },
        { code: "finance.view", label: "Ver financeiro", description: "Consultar lançamentos e fluxo" },
        { code: "finance.manage", label: "Gerenciar contas", description: "Baixar e registrar títulos" },
      ],
    },
    {
      key: "reports_audit",
      title: "Relatórios e auditoria",
      description: "Indicadores da loja e histórico de eventos críticos.",
      items: [
        { code: "report.view", label: "Ver relatórios", description: "Métricas e exportações da loja" },
        { code: "audit.view", label: "Ver auditoria", description: "Consultar eventos auditados" },
      ],
    },
  ],
};

export const passwordComplexitySchema = z
  .string()
  .min(10, "A senha deve ter ao menos 10 caracteres.")
  .max(128, "A senha pode ter no máximo 128 caracteres.")
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    message: "A senha deve combinar letras e números.",
  });

const permissionOverridesSchema = z.record(z.string(), z.boolean()).transform((raw) => {
  const sanitized: Record<string, boolean> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (isPermission(key)) {
      sanitized[key] = value;
    }
  }
  return sanitized;
});

export const storeAccessInputSchema = z.object({
  businessUnitId: z.string().uuid("Unidade operacional inválida."),
  roleCode: storeRoleSchema,
  overrides: permissionOverridesSchema.default({}),
});

export type StoreAccessInput = z.infer<typeof storeAccessInputSchema>;

function validateUniqueStoreAccesses(
  storeAccesses: readonly StoreAccessInput[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const access of storeAccesses) {
    if (seen.has(access.businessUnitId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["storeAccesses"],
        message: "Há lojas duplicadas na lista de acessos.",
      });
      return;
    }
    seen.add(access.businessUnitId);
  }
}

export const createUserSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Informe o nome completo (mínimo 2 caracteres).")
      .max(120, "O nome pode ter no máximo 120 caracteres."),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email("Informe um e-mail válido.")),
    phone: z.string().trim().max(40, "O telefone pode ter no máximo 40 caracteres.").optional().default(""),
    isOrgAdmin: z.boolean().default(false),
    storeAccesses: z.array(storeAccessInputSchema).default([]),
    password: passwordComplexitySchema,
    mustChangePassword: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    validateUniqueStoreAccesses(data.storeAccesses, ctx);
  });

export const updateUserSchema = z
  .object({
    profileId: z.string().uuid("Usuário inválido."),
    name: z
      .string()
      .trim()
      .min(2, "Informe o nome completo (mínimo 2 caracteres).")
      .max(120, "O nome pode ter no máximo 120 caracteres."),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email("Informe um e-mail válido.")),
    phone: z.string().trim().max(40, "O telefone pode ter no máximo 40 caracteres.").optional().default(""),
    isOrgAdmin: z.boolean().default(false),
    storeAccesses: z.array(storeAccessInputSchema).default([]),
  })
  .superRefine((data, ctx) => {
    validateUniqueStoreAccesses(data.storeAccesses, ctx);
  });

export const changePasswordSchema = z
  .object({
    profileId: z.string().uuid("Usuário inválido."),
    password: passwordComplexitySchema,
    confirmation: z.string().optional(),
    mustChangePassword: z.boolean().default(true),
  })
  .refine((data) => data.confirmation === undefined || data.password === data.confirmation, {
    message: "A confirmação da senha não confere.",
    path: ["confirmation"],
  });

export function generateStrongPassword(): string {
  const letters = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz";
  const digits = "23456789";
  let result = "Sc9a";
  for (let i = 0; i < 8; i += 1) {
    const pool = i % 3 === 0 ? digits : letters;
    result += pool[Math.floor(Math.random() * pool.length)];
  }
  return result;
}

export const toggleUserStatusSchema = z.object({
  profileId: z.string().uuid("Usuário inválido."),
  active: z.boolean(),
});

export const archiveUserSchema = z.object({
  profileId: z.string().uuid("Usuário inválido."),
  archived: z.boolean(),
});

export type CreateUserInput = z.input<typeof createUserSchema>;
export type UpdateUserInput = z.input<typeof updateUserSchema>;
export type ChangePasswordInput = z.input<typeof changePasswordSchema>;

/**
 * Calcula apenas as diferenças explícitas em relação ao perfil padrão da loja,
 * restringindo ao conjunto de permissões aplicável ao segmento da unidade.
 */
export function computeStorePermissionOverrides(
  roleCode: AnyOperationalRoleCode | string,
  unitType: BusinessUnitType,
  effectiveSet: ReadonlySet<Permission>,
): Record<string, boolean> {
  const defaultSet = new Set(getDefaultPermissionsForStoreRole(roleCode, unitType));
  const overrides: Record<string, boolean> = {};

  for (const moduleDef of STORE_MODULE_CATALOG[unitType]) {
    for (const item of moduleDef.items) {
      if (!isPermissionApplicableToUnit(item.code, unitType)) continue;
      const shouldGrant = effectiveSet.has(item.code);
      const isDefault = defaultSet.has(item.code);
      if (shouldGrant !== isDefault) {
        overrides[item.code] = shouldGrant;
      }
    }
  }

  return overrides;
}

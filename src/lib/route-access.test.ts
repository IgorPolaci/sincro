import { describe, expect, it } from "vitest";
import {
  ADMIN_ONLY_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SYSTEM_ROLE_CODES,
  computeEffectivePermissions,
  getDefaultPermissionsForStoreRole,
  permissions,
} from "./permission-catalog";
import {
  ADMIN_USERS_HREF,
  ASSISTANCE_MENU,
  DELIVERY_MENU,
  ROUTE_PERMISSIONS,
  canAccessRoute,
  filterMenuGroups,
  getFirstAllowedRoute,
  getRequiredPermissionForRoute,
  hasDashboardWidgetsAccess,
} from "./route-access";

describe("route-access e perfis padrão", () => {
  it("mapeia permissão obrigatória para todos os itens de menu e rotas centrais", () => {
    for (const group of [...ASSISTANCE_MENU, ...DELIVERY_MENU]) {
      for (const item of group.items) {
        expect(ROUTE_PERMISSIONS[item.href]).toBeDefined();
        expect(getRequiredPermissionForRoute(item.href)).not.toBeNull();
      }
    }
    expect(ROUTE_PERMISSIONS[ADMIN_USERS_HREF]).toBe("user.manage");
    expect(getRequiredPermissionForRoute(ADMIN_USERS_HREF)).toBe("user.manage");
    expect(getRequiredPermissionForRoute("/configuracoes/usuarios")).toBe("user.manage");
    expect(getRequiredPermissionForRoute("/configuracoes/servicos")).toBe("service_catalog.manage");
    expect(getRequiredPermissionForRoute("/delivery/configuracoes")).toBe("delivery_settings.manage");
    expect(getRequiredPermissionForRoute("/ecommerce")).toBe("ecommerce.manage");
    expect(getRequiredPermissionForRoute("/monitoramento")).toBe("monitoring.view");
    expect(getRequiredPermissionForRoute("/tv")).toBe("monitoring.view");
    expect(getRequiredPermissionForRoute("/dashboard")).toBeNull();
  });

  it("define rótulos de exibição para ADMIN, ATENDENTE e TECNICO", () => {
    expect(SYSTEM_ROLE_CODES).toEqual(["ADMIN", "ATENDENTE", "TECNICO"]);
    expect(ROLE_LABELS).toEqual({
      ADMIN: "Administrador",
      ATENDENTE: "Atendente",
      TECNICO: "Técnico",
    });
  });

  it("bloqueia Relatórios, Financeiro, Auditoria, Serviços e Administração para ATENDENTE e TECNICO", () => {
    const blockedRoutes = [
      "/relatorios",
      "/api/relatorios/vendas.csv",
      "/financeiro",
      "/financeiro/fluxo-de-caixa",
      "/auditoria",
      "/configuracoes",
      "/configuracoes/importacao",
      "/configuracoes/servicos",
      "/configuracoes/usuarios",
      "/admin/usuarios",
      "/usuarios",
      "/caixa",
    ];

    for (const role of ["ATENDENTE", "TECNICO"] as const) {
      const granted = getDefaultPermissionsForStoreRole(role, "TECHNICAL_ASSISTANCE");
      for (const route of blockedRoutes) {
        expect(canAccessRoute(route, granted, "TECHNICAL_ASSISTANCE"), `${role} não deve acessar ${route}`).toBe(
          false,
        );
      }

      const assistanceFiltered = filterMenuGroups(ASSISTANCE_MENU, granted);
      const deliveryFiltered = filterMenuGroups(
        DELIVERY_MENU,
        getDefaultPermissionsForStoreRole(role, "STORE_DELIVERY"),
      );

      expect(assistanceFiltered.find((g) => g.label === "Gestão")?.items.map((i) => i.href)).toEqual([
        "/monitoramento",
      ]);
      expect(deliveryFiltered.flatMap((g) => g.items).some((item) => item.href === "/relatorios")).toBe(false);
      expect(deliveryFiltered.flatMap((g) => g.items).some((item) => item.href === "/auditoria")).toBe(false);
    }

    const techAssistance = filterMenuGroups(
      ASSISTANCE_MENU,
      getDefaultPermissionsForStoreRole("TECNICO", "TECHNICAL_ASSISTANCE"),
    );
    expect(techAssistance.flatMap((g) => g.items).map((i) => i.href)).toEqual([
      "/ordens-de-servico",
      "/clientes",
      "/produtos",
      "/estoque",
      "/monitoramento",
    ]);

    const attendantAssistance = filterMenuGroups(
      ASSISTANCE_MENU,
      getDefaultPermissionsForStoreRole("ATENDENTE", "TECHNICAL_ASSISTANCE"),
    );
    expect(attendantAssistance.flatMap((g) => g.items).map((i) => i.href)).toEqual([
      "/ordens-de-servico",
      "/ordens-de-servico/nova",
      "/clientes",
      "/produtos",
      "/estoque",
      "/vendas",
      "/recibos",
      "/monitoramento",
    ]);

    expect(canAccessRoute("/recibos", ROLE_DEFAULT_PERMISSIONS.TECNICO, "TECHNICAL_ASSISTANCE")).toBe(false);
    expect(canAccessRoute("/recibos/novo", ROLE_DEFAULT_PERMISSIONS.TECNICO, "TECHNICAL_ASSISTANCE")).toBe(false);
    expect(canAccessRoute("/recibos", ROLE_DEFAULT_PERMISSIONS.ATENDENTE, "TECHNICAL_ASSISTANCE")).toBe(true);
    expect(canAccessRoute("/recibos/novo", ROLE_DEFAULT_PERMISSIONS.ATENDENTE, "TECHNICAL_ASSISTANCE")).toBe(true);
    expect(canAccessRoute("/clientes/editar", ROLE_DEFAULT_PERMISSIONS.ATENDENTE, "TECHNICAL_ASSISTANCE")).toBe(true);
    expect(canAccessRoute("/clientes/editar", ROLE_DEFAULT_PERMISSIONS.TECNICO, "TECHNICAL_ASSISTANCE")).toBe(false);
  });

  it("isola rotas exclusivas entre Assistência e Loja/Delivery", () => {
    const adminPerms = ROLE_DEFAULT_PERMISSIONS.ADMIN;
    expect(canAccessRoute("/configuracoes/servicos", adminPerms, "TECHNICAL_ASSISTANCE")).toBe(true);
    expect(canAccessRoute("/configuracoes/servicos", adminPerms, "STORE_DELIVERY")).toBe(false);
    expect(canAccessRoute("/ordens-de-servico", adminPerms, "STORE_DELIVERY")).toBe(false);
    expect(canAccessRoute("/pedidos", adminPerms, "TECHNICAL_ASSISTANCE")).toBe(false);
    expect(canAccessRoute("/ecommerce", adminPerms, "STORE_DELIVERY")).toBe(true);
    expect(canAccessRoute("/ecommerce", adminPerms, "TECHNICAL_ASSISTANCE")).toBe(false);
    expect(canAccessRoute("/delivery/configuracoes", adminPerms, "TECHNICAL_ASSISTANCE")).toBe(false);
  });

  it("resolve primeira rota permitida e acesso aos cards do dashboard", () => {
    expect(hasDashboardWidgetsAccess("TECHNICAL_ASSISTANCE", ["product.view"])).toBe(false);
    expect(hasDashboardWidgetsAccess("TECHNICAL_ASSISTANCE", ["service_order.view"])).toBe(true);
    expect(hasDashboardWidgetsAccess("STORE_DELIVERY", ["ecommerce.manage"])).toBe(false);
    expect(hasDashboardWidgetsAccess("STORE_DELIVERY", ["delivery.view"])).toBe(true);

    expect(getFirstAllowedRoute("TECHNICAL_ASSISTANCE", ["product.view"])).toBe("/produtos");
    expect(getFirstAllowedRoute("STORE_DELIVERY", ["ecommerce.manage"])).toBe("/ecommerce");
    expect(getFirstAllowedRoute("STORE_DELIVERY", [])).toBeNull();
  });

  it("permite tudo ao perfil ADMIN dentro do segmento correspondente e preserva grupos", () => {
    const adminPerms = ROLE_DEFAULT_PERMISSIONS.ADMIN;
    expect(filterMenuGroups(ASSISTANCE_MENU, adminPerms)).toEqual(ASSISTANCE_MENU);
    expect(filterMenuGroups(DELIVERY_MENU, adminPerms)).toEqual(DELIVERY_MENU);
  });

  it("omite grupos que ficarem vazios após filtrar permissões", () => {
    expect(filterMenuGroups(ASSISTANCE_MENU, [])).toEqual([]);
    expect(filterMenuGroups(DELIVERY_MENU, [])).toEqual([]);
    const onlyInventory = filterMenuGroups(DELIVERY_MENU, ["inventory.view"]);
    expect(onlyInventory).toHaveLength(1);
    expect(onlyInventory[0].label).toBe("Gestão");
    expect(onlyInventory[0].items.map((i) => i.href)).toEqual(["/estoque"]);
  });
});

describe("computeEffectivePermissions (perfil + overrides + segmento)", () => {
  it("ADMIN sempre possui todas as permissões globais quando sem filtro de unidade", () => {
    const effective = computeEffectivePermissions({
      roleCode: "ADMIN",
      overrides: [
        { code: "user.manage", granted: false },
        { code: "settings.manage", granted: false },
        { code: "report.view", granted: false },
      ],
    });
    expect(effective).toEqual([...permissions]);
    expect(effective).toContain("user.manage");
    expect(effective).toContain("settings.manage");
  });

  it("aplica overrides de concessão e revogação sobre o perfil padrão sem conceder módulos do outro segmento", () => {
    const withReport = computeEffectivePermissions({
      roleCode: "ATENDENTE",
      unitType: "TECHNICAL_ASSISTANCE",
      overrides: [
        { code: "report.view", granted: true },
        { code: "sale.view", granted: false },
        { code: "ecommerce.manage", granted: true },
      ],
    });

    expect(withReport).toContain("report.view");
    expect(withReport).not.toContain("sale.view");
    expect(withReport).not.toContain("ecommerce.manage");
    expect(canAccessRoute("/relatorios", withReport, "TECHNICAL_ASSISTANCE")).toBe(true);
    expect(canAccessRoute("/vendas", withReport, "TECHNICAL_ASSISTANCE")).toBe(false);
    expect(
      filterMenuGroups(ASSISTANCE_MENU, withReport)
        .find((g) => g.label === "Gestão")
        ?.items.map((i) => i.href),
    ).toEqual(["/relatorios", "/relatorios/assistencia", "/monitoramento"]);
  });

  it("ignora overrides concedendo user.manage ou settings.manage para não-ADMIN", () => {
    for (const roleCode of ["ATENDENTE", "TECNICO"] as const) {
      const effective = computeEffectivePermissions({
        roleCode,
        unitType: "TECHNICAL_ASSISTANCE",
        overrides: ADMIN_ONLY_PERMISSIONS.map((code) => ({ code, granted: true })),
      });
      expect(effective).not.toContain("user.manage");
      expect(effective).not.toContain("settings.manage");
      expect(canAccessRoute("/configuracoes", effective)).toBe(false);
      expect(canAccessRoute("/admin/usuarios", effective)).toBe(false);
    }
  });
});

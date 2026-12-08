import { describe, expect, it } from "vitest";
import {
  ADMIN_ONLY_PERMISSIONS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_LABELS,
  SYSTEM_ROLE_CODES,
  computeEffectivePermissions,
  permissions,
} from "./permission-catalog";
import {
  ASSISTANCE_MENU,
  DELIVERY_MENU,
  HEADER_SETTINGS_HREF,
  ROUTE_PERMISSIONS,
  canAccessRoute,
  filterMenuGroups,
  getRequiredPermissionForRoute,
} from "./route-access";

describe("route-access e perfis padrão", () => {
  it("mapeia permissão obrigatória para todos os itens de menu (Assistência, Delivery e Config.)", () => {
    for (const group of [...ASSISTANCE_MENU, ...DELIVERY_MENU]) {
      for (const item of group.items) {
        expect(ROUTE_PERMISSIONS[item.href]).toBeDefined();
        expect(getRequiredPermissionForRoute(item.href)).not.toBeNull();
      }
    }
    expect(ROUTE_PERMISSIONS[HEADER_SETTINGS_HREF]).toBe("settings.manage");
    expect(getRequiredPermissionForRoute(HEADER_SETTINGS_HREF)).toBe("settings.manage");
    expect(getRequiredPermissionForRoute("/configuracoes/usuarios")).toBe("user.manage");
    expect(getRequiredPermissionForRoute("/configuracoes/servicos")).toBe("service_catalog.manage");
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

  it("bloqueia Relatórios, Financeiro, Auditoria e Configurações para ATENDENTE e TECNICO na matriz padrão", () => {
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
      "/usuarios",
      "/caixa",
    ];

    for (const role of ["ATENDENTE", "TECNICO"] as const) {
      const granted = ROLE_DEFAULT_PERMISSIONS[role];
      for (const route of blockedRoutes) {
        expect(canAccessRoute(route, granted), `${role} não deve acessar ${route}`).toBe(false);
      }

      const assistanceFiltered = filterMenuGroups(ASSISTANCE_MENU, granted);
      const deliveryFiltered = filterMenuGroups(DELIVERY_MENU, granted);

      expect(assistanceFiltered.find((g) => g.label === "Gestão")?.items.map((i) => i.href)).toEqual([
        "/monitoramento",
      ]);
      expect(deliveryFiltered.flatMap((g) => g.items).some((item) => item.href === "/relatorios")).toBe(false);
      expect(deliveryFiltered.flatMap((g) => g.items).some((item) => item.href === "/auditoria")).toBe(false);
    }

    // TECNICO não vê "Nova O.S." nem "Venda no balcão", enquanto ATENDENTE vê
    const techAssistance = filterMenuGroups(ASSISTANCE_MENU, ROLE_DEFAULT_PERMISSIONS.TECNICO);
    expect(techAssistance.flatMap((g) => g.items).map((i) => i.href)).toEqual([
      "/ordens-de-servico",
      "/clientes",
      "/produtos",
      "/estoque",
      "/monitoramento",
    ]);

    const attendantAssistance = filterMenuGroups(ASSISTANCE_MENU, ROLE_DEFAULT_PERMISSIONS.ATENDENTE);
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

    expect(canAccessRoute("/recibos", ROLE_DEFAULT_PERMISSIONS.TECNICO)).toBe(false);
    expect(canAccessRoute("/recibos/novo", ROLE_DEFAULT_PERMISSIONS.TECNICO)).toBe(false);
    expect(canAccessRoute("/recibos", ROLE_DEFAULT_PERMISSIONS.ATENDENTE)).toBe(true);
    expect(canAccessRoute("/recibos/novo", ROLE_DEFAULT_PERMISSIONS.ATENDENTE)).toBe(true);
    expect(canAccessRoute("/clientes/editar", ROLE_DEFAULT_PERMISSIONS.ATENDENTE)).toBe(true);
    expect(canAccessRoute("/clientes/editar", ROLE_DEFAULT_PERMISSIONS.TECNICO)).toBe(false);

    expect(canAccessRoute("/monitoramento", ROLE_DEFAULT_PERMISSIONS.TECNICO)).toBe(true);
    expect(canAccessRoute("/monitoramento", ROLE_DEFAULT_PERMISSIONS.ATENDENTE)).toBe(true);
  });

  it("permite tudo ao perfil ADMIN e preserva todos os grupos de menu", () => {
    const adminPerms = ROLE_DEFAULT_PERMISSIONS.ADMIN;
    for (const route of Object.keys(ROUTE_PERMISSIONS)) {
      expect(canAccessRoute(route, adminPerms)).toBe(true);
    }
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

describe("computeEffectivePermissions (perfil + overrides)", () => {
  it("ADMIN sempre possui todas as permissões e nunca perde user.manage/settings.manage", () => {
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

  it("aplica overrides de concessão e revogação sobre o perfil padrão", () => {
    const withReport = computeEffectivePermissions({
      roleCode: "ATENDENTE",
      overrides: [
        { code: "report.view", granted: true },
        { code: "sale.view", granted: false },
      ],
    });

    expect(withReport).toContain("report.view");
    expect(withReport).not.toContain("sale.view");
    expect(canAccessRoute("/relatorios", withReport)).toBe(true);
    expect(canAccessRoute("/vendas", withReport)).toBe(false);
    expect(filterMenuGroups(ASSISTANCE_MENU, withReport).find((g) => g.label === "Gestão")?.items.map((i) => i.href)).toEqual([
      "/relatorios",
      "/relatorios/assistencia",
      "/monitoramento",
    ]);
  });

  it("ignora overrides concedendo user.manage ou settings.manage para não-ADMIN", () => {
    for (const roleCode of ["ATENDENTE", "TECNICO"] as const) {
      const effective = computeEffectivePermissions({
        roleCode,
        overrides: ADMIN_ONLY_PERMISSIONS.map((code) => ({ code, granted: true })),
      });
      expect(effective).not.toContain("user.manage");
      expect(effective).not.toContain("settings.manage");
      expect(canAccessRoute("/configuracoes", effective)).toBe(false);
      expect(canAccessRoute("/usuarios", effective)).toBe(false);
    }
  });
});

import { describe, expect, it } from "vitest";
import { getDefaultPermissionsForStoreRole, isPermission, isPermissionApplicableToUnit } from "@/lib/permission-catalog";
import {
  STORE_MODULE_CATALOG,
  archiveUserSchema,
  changePasswordSchema,
  computeStorePermissionOverrides,
  createUserSchema,
  generateStrongPassword,
  toggleUserStatusSchema,
  updateUserSchema,
} from "./schema";

const unitA = "aaaa1111-1111-4111-8111-111111111111";
const unitB = "bbbb2222-2222-4222-8222-222222222222";
const profileId = "cccc3333-3333-4333-8333-333333333333";

describe("users schema e acessos por loja", () => {
  it("valida criação com dados únicos da conta, isOrgAdmin e múltiplas lojas independentes", () => {
    const valid = createUserSchema.safeParse({
      name: "Maria Colaboradora",
      email: "MARIA@EMPRESA.COM ",
      phone: "(11) 99999-0000",
      isOrgAdmin: false,
      storeAccesses: [
        {
          businessUnitId: unitA,
          roleCode: "TECNICO",
          overrides: { "service_order.create": true },
        },
        {
          businessUnitId: unitB,
          roleCode: "ATENDENTE",
          overrides: { "delivery.view": true, "ecommerce.manage": false },
        },
      ],
      password: "SenhaForte123",
      mustChangePassword: true,
    });

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe("maria@empresa.com");
      expect(valid.data.storeAccesses).toHaveLength(2);
    }

    // Permite criar usuário sem vínculo em loja inicialmente (ou admin global sem loja)
    expect(
      createUserSchema.safeParse({
        name: "Admin Global",
        email: "admin@empresa.com",
        isOrgAdmin: true,
        storeAccesses: [],
        password: "SenhaForte123",
      }).success,
    ).toBe(true);

    // Rejeita loja duplicada no mesmo payload
    expect(
      createUserSchema.safeParse({
        name: "Duplicada",
        email: "dup@empresa.com",
        isOrgAdmin: false,
        storeAccesses: [
          { businessUnitId: unitA, roleCode: "ATENDENTE", overrides: {} },
          { businessUnitId: unitA, roleCode: "GERENTE", overrides: {} },
        ],
        password: "SenhaForte123",
      }).success,
    ).toBe(false);

    // Rejeita ADMIN no roleCode operacional de loja e senhas fracas
    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "maria@empresa.com",
        storeAccesses: [{ businessUnitId: unitA, roleCode: "ADMIN", overrides: {} }],
        password: "SenhaForte123",
      }).success,
    ).toBe(false);

    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "maria@empresa.com",
        storeAccesses: [],
        password: "curta",
      }).success,
    ).toBe(false);
  });

  it("valida edição, troca de senha, status e arquivamento", () => {
    expect(
      updateUserSchema.safeParse({
        profileId,
        name: "João Técnico",
        email: "joao@empresa.com",
        phone: "",
        isOrgAdmin: false,
        storeAccesses: [{ businessUnitId: unitA, roleCode: "TECNICO", overrides: {} }],
      }).success,
    ).toBe(true);

    expect(
      changePasswordSchema.safeParse({
        profileId,
        password: "NovaSenha123",
        confirmation: "Diferente123",
      }).success,
    ).toBe(false);

    expect(
      changePasswordSchema.safeParse({
        profileId,
        password: "NovaSenha123",
        mustChangePassword: true,
      }).success,
    ).toBe(true);

    expect(toggleUserStatusSchema.safeParse({ profileId, active: false }).success).toBe(true);
    expect(archiveUserSchema.safeParse({ profileId, archived: true }).success).toBe(true);
  });

  it("gera senha forte compatível com a política", () => {
    const generated = generateStrongPassword();
    expect(generated.length).toBeGreaterThanOrEqual(12);
    expect(
      changePasswordSchema.safeParse({
        profileId,
        password: generated,
        confirmation: generated,
        mustChangePassword: true,
      }).success,
    ).toBe(true);
  });
});

describe("STORE_MODULE_CATALOG e computeStorePermissionOverrides", () => {
  it("mantém módulos distintos e independentes por segmento sem misturar Assistência e Delivery", () => {
    const assistanceKeys = STORE_MODULE_CATALOG.TECHNICAL_ASSISTANCE.map((m) => m.key);
    const deliveryKeys = STORE_MODULE_CATALOG.STORE_DELIVERY.map((m) => m.key);

    expect(assistanceKeys).toContain("service_orders");
    expect(assistanceKeys).toContain("monitoring");
    expect(assistanceKeys).toContain("service_catalog");
    expect(assistanceKeys).not.toContain("ecommerce");
    expect(assistanceKeys).not.toContain("delivery_orders");

    expect(deliveryKeys).toContain("delivery_orders");
    expect(deliveryKeys).toContain("ecommerce");
    expect(deliveryKeys).toContain("delivery_settings");
    expect(deliveryKeys).toContain("sales_pos");
    expect(deliveryKeys).not.toContain("service_orders");
    expect(deliveryKeys).not.toContain("service_catalog");

    for (const [unitType, modules] of Object.entries(STORE_MODULE_CATALOG) as Array<
      ["TECHNICAL_ASSISTANCE" | "STORE_DELIVERY", (typeof STORE_MODULE_CATALOG)["TECHNICAL_ASSISTANCE"]]
    >) {
      for (const mod of modules) {
        for (const item of mod.items) {
          expect(isPermission(item.code)).toBe(true);
          expect(isPermissionApplicableToUnit(item.code, unitType)).toBe(true);
        }
      }
    }
  });

  it("calcula overrides por loja gravando apenas divergências do padrão aplicável ao segmento", () => {
    const defaults = new Set(getDefaultPermissionsForStoreRole("ATENDENTE", "STORE_DELIVERY"));
    expect(computeStorePermissionOverrides("ATENDENTE", "STORE_DELIVERY", defaults)).toEqual({});

    const custom = new Set(defaults);
    custom.add("ecommerce.manage");
    custom.add("user.manage");
    custom.add("service_catalog.manage");
    custom.delete("sale.view");

    expect(computeStorePermissionOverrides("ATENDENTE", "STORE_DELIVERY", custom)).toEqual({
      "ecommerce.manage": true,
      "sale.view": false,
    });
  });
});

import { describe, expect, it } from "vitest";
import { ROLE_DEFAULT_PERMISSIONS, isPermission } from "@/lib/permission-catalog";
import { getRequiredPermissionForRoute, hasPermissionRequirement } from "@/lib/route-access";
import {
  PERMISSION_MATRIX_GROUPS,
  archiveUserSchema,
  changePasswordSchema,
  computePermissionOverrides,
  createUserSchema,
  generateStrongPassword,
  toggleUserStatusSchema,
  updateUserSchema,
} from "./schema";

const unitA = "aaaa1111-1111-4111-8111-111111111111";
const unitB = "bbbb2222-2222-4222-8222-222222222222";
const profileId = "cccc3333-3333-4333-8333-333333333333";

describe("users schema e validações", () => {
  it("valida criação de usuário com e-mail, senha forte, perfil, ambientes obrigatórios e overrides", () => {
    const valid = createUserSchema.safeParse({
      name: "Maria Atendente",
      email: "MARIA@EMPRESA.COM ",
      phone: "(11) 99999-0000",
      roleCode: "ATENDENTE",
      unitIds: [unitA],
      overrides: { "report.view": true },
      password: "SenhaForte123",
      mustChangePassword: true,
    });

    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.email).toBe("maria@empresa.com");
    }

    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "email-invalido",
        roleCode: "ATENDENTE",
        unitIds: [unitA],
        password: "SenhaForte123",
      }).success,
    ).toBe(false);

    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "maria@empresa.com",
        roleCode: "GERENTE",
        unitIds: [unitA],
        password: "SenhaForte123",
      }).success,
    ).toBe(false);

    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "maria@empresa.com",
        roleCode: "TECNICO",
        unitIds: [],
        password: "SenhaForte123",
      }).success,
    ).toBe(false);

    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "maria@empresa.com",
        roleCode: "TECNICO",
        unitIds: [unitA],
        password: "curta",
      }).success,
    ).toBe(false);

    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "maria@empresa.com",
        roleCode: "TECNICO",
        unitIds: [unitA],
        password: "apenasletrassemnumero",
      }).success,
    ).toBe(false);

    expect(
      createUserSchema.safeParse({
        name: "Maria",
        email: "maria@empresa.com",
        roleCode: "TECNICO",
        unitIds: [unitA],
        overrides: { "permissao.inexistente": true },
        password: "SenhaForte123",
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
        roleCode: "TECNICO",
        unitIds: [unitA, unitB],
        overrides: { "sale.view": true },
      }).success,
    ).toBe(true);

    expect(
      changePasswordSchema.safeParse({
        profileId,
        password: "NovaSenha123",
        confirmation: "Diferente123",
        mustChangePassword: true,
      }).success,
    ).toBe(false);

    expect(
      changePasswordSchema.safeParse({
        profileId,
        password: "NovaSenha123",
        confirmation: "NovaSenha123",
        mustChangePassword: false,
      }).success,
    ).toBe(true);

    expect(toggleUserStatusSchema.safeParse({ profileId, active: false }).success).toBe(true);
    expect(archiveUserSchema.safeParse({ profileId, archived: true }).success).toBe(true);
  });

  it("gera senha forte compatível com a política de senha", () => {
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

describe("computePermissionOverrides e matriz item -> códigos", () => {
  it("grava apenas diferenças em relação ao padrão do perfil e ignora administrativas", () => {
    expect(computePermissionOverrides("ATENDENTE", ROLE_DEFAULT_PERMISSIONS.ATENDENTE)).toEqual({});

    const custom = new Set(ROLE_DEFAULT_PERMISSIONS.ATENDENTE);
    custom.add("report.view");
    custom.add("user.manage");
    custom.add("settings.manage");
    custom.delete("sale.view");
    custom.delete("sale.create");

    expect(computePermissionOverrides("ATENDENTE", custom)).toEqual({
      "report.view": true,
      "sale.view": false,
      "sale.create": false,
    });

    expect(computePermissionOverrides("ADMIN", ["customer.view"])).toEqual({});
  });

  it("mapeia cada item da matriz para códigos válidos e alinhados ao route-access", () => {
    expect(PERMISSION_MATRIX_GROUPS.map((group) => group.label)).toEqual([
      "Atendimento",
      "Operação",
      "Gestão",
      "Configurações",
      "Loja e Delivery",
    ]);

    for (const group of PERMISSION_MATRIX_GROUPS) {
      for (const item of group.items) {
        expect(item.codes.length).toBeGreaterThan(0);
        expect(item.codes).toContain(item.primaryCode);
        for (const code of item.codes) {
          expect(isPermission(code)).toBe(true);
        }

        const routeRequirement = getRequiredPermissionForRoute(item.route);
        expect(routeRequirement).not.toBeNull();
        if (routeRequirement) {
          expect(hasPermissionRequirement(item.codes, routeRequirement)).toBe(true);
        }
      }
    }
  });
});

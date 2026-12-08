import { describe, expect, it } from "vitest";
import { customerSchema, normalizeCustomerPayload } from "./customer";

describe("customerSchema", () => {
  it("allows minimal customer without document or address", () => {
    const result = customerSchema.safeParse({
      type: "PERSON",
      name: "Maria Silva",
      document: "",
      email: "",
    });
    expect(result.success).toBe(true);
  });

  it("rejects invalid CPF and invalid CNPJ", () => {
    const badCpf = customerSchema.safeParse({
      type: "PERSON",
      name: "Maria Silva",
      document: "111.111.111-11",
    });
    expect(badCpf.success).toBe(false);

    const badCnpj = customerSchema.safeParse({
      type: "COMPANY",
      name: "Empresa Teste",
      document: "11.222.333/0001-99",
    });
    expect(badCnpj.success).toBe(false);
  });

  it("accepts valid CPF and valid CNPJ", () => {
    expect(
      customerSchema.safeParse({
        type: "PERSON",
        name: "Maria Silva",
        document: "52998224725",
      }).success,
    ).toBe(true);

    expect(
      customerSchema.safeParse({
        type: "COMPANY",
        name: "Empresa Teste",
        document: "11222333000181",
      }).success,
    ).toBe(true);
  });

  it("rejects partial address missing street, city or state", () => {
    const partial = customerSchema.safeParse({
      type: "PERSON",
      name: "Maria Silva",
      address: {
        zip_code: "87025-000",
        street: "",
        city: "",
        state: "",
      },
    });
    expect(partial.success).toBe(false);
    if (!partial.success) {
      const paths = partial.error.issues.map((i) => i.path.join("."));
      expect(paths).toContain("address.street");
      expect(paths).toContain("address.city");
      expect(paths).toContain("address.state");
    }
  });

  it("rejects incomplete zip code when address is filled", () => {
    const badZip = customerSchema.safeParse({
      type: "PERSON",
      name: "Maria Silva",
      address: {
        zip_code: "8702",
        street: "Av. Kakogawa",
        city: "Maringá",
        state: "PR",
      },
    });
    expect(badZip.success).toBe(false);
  });

  it("accepts complete address including S/N and normalizes zip_code and document", () => {
    const parsed = customerSchema.parse({
      type: "PERSON",
      name: "Maria Silva",
      document: "52998224725",
      email: "MARIA@EXAMPLE.COM",
      address: {
        zip_code: "87025-000",
        street: "Av. Kakogawa",
        number: "S/N",
        neighborhood: "Zona 05",
        city: "Maringá",
        state: "PR",
      },
    });

    const normalized = normalizeCustomerPayload(parsed);
    expect(normalized.customer.document).toBe("529.982.247-25");
    expect(normalized.customer.email).toBe("maria@example.com");
    expect(normalized.address.zip_code).toBe("87025000");
    expect(normalized.address.number).toBe("S/N");
  });
});

import { describe, expect, it } from "vitest";
import {
  UF_LIST,
  formatCep,
  formatCnpj,
  formatCpf,
  formatDocument,
  formatPhoneBr,
  maskDocument,
  onlyDigits,
  validateCnpj,
  validateCpf,
} from "./br-documents";

describe("br-documents", () => {
  it("lists all 27 Brazilian UFs", () => {
    expect(UF_LIST).toHaveLength(27);
    expect(UF_LIST).toContain("PR");
    expect(UF_LIST).toContain("SP");
    expect(UF_LIST).toContain("DF");
  });

  it("extracts only digits", () => {
    expect(onlyDigits("123.456.789-01")).toBe("12345678901");
    expect(onlyDigits(null)).toBe("");
    expect(onlyDigits(undefined)).toBe("");
  });

  it("validates valid and invalid CPFs", () => {
    expect(validateCpf("52998224725")).toBe(true);
    expect(validateCpf("529.982.247-25")).toBe(true);
    expect(validateCpf("11144477735")).toBe(true);
    expect(validateCpf("111.111.111-11")).toBe(false);
    expect(validateCpf("000.000.000-00")).toBe(false);
    expect(validateCpf("529.982.247-26")).toBe(false);
    expect(validateCpf("12345")).toBe(false);
  });

  it("validates valid and invalid CNPJs", () => {
    expect(validateCnpj("34.900.334/0001-33")).toBe(true);
    expect(validateCnpj("11.222.333/0001-81")).toBe(true);
    expect(validateCnpj("11222333000181")).toBe(true);
    expect(validateCnpj("00.000.000/0000-00")).toBe(false);
    expect(validateCnpj("11.111.111/1111-11")).toBe(false);
    expect(validateCnpj("11.222.333/0001-82")).toBe(false);
    expect(validateCnpj("12345678")).toBe(false);
  });

  it("formats CPF, CNPJ, document, phone and CEP", () => {
    expect(formatCpf("52998224725")).toBe("529.982.247-25");
    expect(formatCpf("52998")).toBe("529.98");
    expect(formatCnpj("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatDocument("52998224725", "PERSON")).toBe("529.982.247-25");
    expect(formatDocument("11222333000181", "COMPANY")).toBe("11.222.333/0001-81");
    expect(formatDocument("11222333000181")).toBe("11.222.333/0001-81");
    expect(formatPhoneBr("44999195079")).toBe("(44) 99919-5079");
    expect(formatPhoneBr("4432221111")).toBe("(44) 3222-1111");
    expect(formatCep("87025000")).toBe("87025-000");
  });

  it("masks CPF and CNPJ safely", () => {
    expect(maskDocument("529.982.247-25")).toBe("***.***.***-25");
    expect(maskDocument("11.222.333/0001-81")).toBe("**.***.***/****-81");
    expect(maskDocument("")).toBe("");
  });
});

import { describe, expect, it } from "vitest";
import {
  buildImportIssuesCsv,
  detectCsvDelimiter,
  parseAndValidateCustomerCsv,
  parseCsvRecords,
  splitIntoBatches,
} from "./customer-csv";
import { customerImportRowSchema } from "@/lib/validations/customer-import";

const HEADER =
  "external_ref;tipo;nome;razao_social;documento;inscricao_estadual;telefone;whatsapp;email;data_nascimento;cep;endereco;numero;bairro;cidade;uf;observacoes;avisos";

describe("customer CSV parser", () => {
  it("lê CSV com BOM UTF-8, ponto e vírgula, aspas escapadas e linhas vazias", () => {
    const csv = [
      `\uFEFF${HEADER}`,
      "",
      'ossystem:101;PERSON;"Maria ""Duda"" Silva";;123.456.789-00;;(11) 3333-4444;11999990000;maria@exemplo.local;1990-05-12;01001-000;"Rua A; Bloco B";100;Centro;São Paulo;sp;"Cliente antigo\nVIP";Verificar telefone',
      "   ;   ",
      "ossystem:102;COMPANY;Empresa Exemplo Ltda;Empresa Exemplo Comercio Ltda;12.345.678/0001-99;123456789;;;;;;; ;;;;;",
    ].join("\r\n");

    expect(detectCsvDelimiter(csv)).toBe(";");
    const records = parseCsvRecords(csv);
    expect(records).toHaveLength(3);

    const parsed = parseAndValidateCustomerCsv(csv);
    expect(parsed.structureError).toBeUndefined();
    expect(parsed.totalRows).toBe(2);
    expect(parsed.validRows).toHaveLength(2);
    expect(parsed.warningCount).toBe(1);
    expect(parsed.errorCount).toBe(0);

    expect(parsed.validRows[0]).toEqual({
      row_number: 2,
      external_ref: "ossystem:101",
      type: "PERSON",
      name: 'Maria "Duda" Silva',
      legal_name: null,
      document: "123.456.789-00",
      state_registration: null,
      phone: "(11) 3333-4444",
      whatsapp: "11999990000",
      email: "maria@exemplo.local",
      birth_date: "1990-05-12",
      zip_code: "01001-000",
      street: "Rua A; Bloco B",
      number: "100",
      complement: null,
      neighborhood: "Centro",
      city: "São Paulo",
      state: "SP",
      notes: "Cliente antigo\nVIP",
    });
    expect("avisos" in parsed.validRows[0]).toBe(false);

    expect(parsed.validRows[1]).toMatchObject({
      row_number: 3,
      external_ref: "ossystem:102",
      type: "COMPANY",
      name: "Empresa Exemplo Ltda",
      email: null,
      birth_date: null,
      state: null,
    });

    expect(parsed.issues).toEqual([
      {
        rowNumber: 2,
        externalRef: "ossystem:101",
        name: 'Maria "Duda" Silva',
        kind: "WARNING",
        message: "Verificar telefone",
      },
    ]);
  });

  it("detecta delimitador vírgula quando aplicável e reporta cabeçalho ausente", () => {
    const commaCsv = "external_ref,tipo,nome,email\nossystem:1,PERSON,Ana Paula,ana@exemplo.local";
    expect(detectCsvDelimiter(commaCsv)).toBe(",");
    const parsed = parseAndValidateCustomerCsv(commaCsv);
    expect(parsed.validRows).toHaveLength(1);
    expect(parsed.validRows[0].name).toBe("Ana Paula");

    const invalidHeader = parseAndValidateCustomerCsv("codigo;titulo\n1;Teste");
    expect(invalidHeader.structureError).toContain("Cabeçalho inválido");
  });
});

describe("customerImportRowSchema", () => {
  it("converte campos vazios para null e mantém formatação de documento/telefone", () => {
    const result = customerImportRowSchema.safeParse({
      row_number: 2,
      external_ref: "  ",
      type: "person",
      name: "  Carlos Pereira  ",
      legal_name: "",
      document: " 390.111.220-01 ",
      state_registration: "",
      phone: " 11981112001 ",
      whatsapp: "",
      email: "",
      birth_date: "",
      zip_code: "",
      street: "",
      number: "",
      neighborhood: "",
      city: "",
      state: "",
      notes: "",
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.external_ref).toBeNull();
      expect(result.data.type).toBe("PERSON");
      expect(result.data.document).toBe("390.111.220-01");
      expect(result.data.phone).toBe("11981112001");
      expect(result.data.whatsapp).toBeNull();
      expect(result.data.email).toBeNull();
      expect(result.data.birth_date).toBeNull();
      expect(result.data.state).toBeNull();
      expect(result.data.notes).toBeNull();

      // Garante idempotência na revalidação do servidor após normalização no cliente (null -> null)
      const serverReparse = customerImportRowSchema.safeParse(result.data);
      expect(serverReparse.success).toBe(true);
    }
  });

  it("rejeita e-mail inválido, UF inválida, data inválida e limites excedidos", () => {
    const invalid = customerImportRowSchema.safeParse({
      row_number: 5,
      external_ref: "ossystem:55",
      type: "OUTRO",
      name: "AB",
      legal_name: "",
      document: "1234567890123456789",
      state_registration: "",
      phone: "123456789012345678901",
      whatsapp: "",
      email: "email-invalido",
      birth_date: "2026-02-30",
      zip_code: "",
      street: "",
      number: "",
      neighborhood: "",
      city: "",
      state: "SP1",
      notes: "",
    });

    expect(invalid.success).toBe(false);
    if (!invalid.success) {
      const messages = invalid.error.issues.map((i) => i.message);
      expect(messages).toContain("Tipo deve ser PERSON ou COMPANY");
      expect(messages).toContain("Nome deve ter ao menos 3 caracteres");
      expect(messages).toContain("Documento deve ter no máximo 18 caracteres");
      expect(messages).toContain("Telefone deve ter no máximo 20 caracteres");
      expect(messages).toContain("E-mail inválido");
      expect(messages).toContain("Data de nascimento inválida (use AAAA-MM-DD)");
      expect(messages).toContain("UF deve ter 2 letras");
    }
  });
});

describe("splitIntoBatches & CSV de erros", () => {
  it("divide em lotes de 200 linhas mantendo a sobra no último lote", () => {
    const items = Array.from({ length: 405 }, (_, i) => i + 1);
    const batches = splitIntoBatches(items, 200);
    expect(batches).toHaveLength(3);
    expect(batches[0]).toHaveLength(200);
    expect(batches[1]).toHaveLength(200);
    expect(batches[2]).toEqual([401, 402, 403, 404, 405]);
    expect(splitIntoBatches([], 200)).toEqual([]);
    expect(() => splitIntoBatches(items, 0)).toThrow();
  });

  it("gera CSV de erros com BOM e proteção contra fórmula", () => {
    const csv = buildImportIssuesCsv([
      {
        rowNumber: 3,
        externalRef: "ossystem:9",
        name: "=CMD()",
        kind: "ERROR",
        message: "E-mail inválido",
      },
    ]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain('"\'=CMD()"');
    expect(csv).toContain('"E-mail inválido"');
  });
});

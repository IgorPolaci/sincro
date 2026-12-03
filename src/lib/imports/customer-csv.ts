import {
  IMPORT_BATCH_SIZE,
  customerImportRowSchema,
  type CustomerImportRow,
} from "@/lib/validations/customer-import";

export const CUSTOMER_CSV_EXPECTED_COLUMNS = [
  "external_ref",
  "tipo",
  "nome",
  "razao_social",
  "documento",
  "inscricao_estadual",
  "telefone",
  "whatsapp",
  "email",
  "data_nascimento",
  "cep",
  "endereco",
  "numero",
  "bairro",
  "cidade",
  "uf",
  "observacoes",
  "avisos",
] as const;

export type CustomerImportIssueKind = "ERROR" | "WARNING";

export type CustomerImportPreviewIssue = {
  rowNumber: number;
  externalRef: string | null;
  name: string;
  kind: CustomerImportIssueKind;
  message: string;
};

export type CustomerCsvValidationResult = {
  delimiter: ";" | ",";
  headers: string[];
  structureError?: string;
  totalRows: number;
  validRows: CustomerImportRow[];
  warningCount: number;
  errorCount: number;
  issues: CustomerImportPreviewIssue[];
};

export function stripUtf8Bom(text: string): string {
  return text.replace(/^\uFEFF/, "");
}

export function detectCsvDelimiter(rawText: string): ";" | "," {
  const clean = stripUtf8Bom(rawText);
  let inQuotes = false;
  let semicolons = 0;
  let commas = 0;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (ch === '"') {
      if (inQuotes && clean[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (semicolons > 0 || commas > 0) break;
      continue;
    }
    if (!inQuotes) {
      if (ch === ";") semicolons += 1;
      else if (ch === ",") commas += 1;
    }
  }

  return commas > semicolons ? "," : ";";
}

export function parseCsvRecords(rawText: string, explicitDelimiter?: ";" | ","): string[][] {
  const clean = stripUtf8Bom(rawText);
  if (!clean.trim()) return [];

  const delimiter = explicitDelimiter ?? detectCsvDelimiter(clean);
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];

    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
      continue;
    }

    if (ch === delimiter) {
      currentRow.push(currentField);
      currentField = "";
      continue;
    }

    if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && clean[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField);
      if (currentRow.some((cell) => cell.trim() !== "")) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
      continue;
    }

    currentField += ch;
  }

  currentRow.push(currentField);
  if (currentRow.some((cell) => cell.trim() !== "")) {
    rows.push(currentRow);
  }

  return rows;
}

export function parseAndValidateCustomerCsv(rawText: string): CustomerCsvValidationResult {
  const delimiter = detectCsvDelimiter(rawText);
  const records = parseCsvRecords(rawText, delimiter);

  if (records.length === 0) {
    return {
      delimiter,
      headers: [],
      structureError: "O arquivo CSV está vazio.",
      totalRows: 0,
      validRows: [],
      warningCount: 0,
      errorCount: 0,
      issues: [],
    };
  }

  const headers = records[0].map((header) => header.trim().toLowerCase());
  const indexByHeader = new Map<string, number>();
  headers.forEach((header, index) => {
    if (header && !indexByHeader.has(header)) {
      indexByHeader.set(header, index);
    }
  });

  const requiredColumns = ["tipo", "nome"];
  const missingRequired = requiredColumns.filter((col) => !indexByHeader.has(col));
  if (missingRequired.length > 0) {
    return {
      delimiter,
      headers,
      structureError: `Cabeçalho inválido. Colunas obrigatórias ausentes: ${missingRequired.join(", ")}.`,
      totalRows: 0,
      validRows: [],
      warningCount: 0,
      errorCount: 0,
      issues: [],
    };
  }

  const readCell = (cells: string[], column: string) => {
    const idx = indexByHeader.get(column);
    return idx === undefined ? "" : (cells[idx] ?? "");
  };

  const validRows: CustomerImportRow[] = [];
  const issues: CustomerImportPreviewIssue[] = [];
  let warningCount = 0;
  let errorCount = 0;

  for (let i = 1; i < records.length; i += 1) {
    const cells = records[i];
    const rowNumber = i + 1;
    const rawExternalRef = readCell(cells, "external_ref").trim() || null;
    const rawName = readCell(cells, "nome").trim();
    const rawWarning = readCell(cells, "avisos").trim();

    const parsed = customerImportRowSchema.safeParse({
      row_number: rowNumber,
      external_ref: readCell(cells, "external_ref"),
      type: readCell(cells, "tipo"),
      name: readCell(cells, "nome"),
      legal_name: readCell(cells, "razao_social"),
      document: readCell(cells, "documento"),
      state_registration: readCell(cells, "inscricao_estadual"),
      phone: readCell(cells, "telefone"),
      whatsapp: readCell(cells, "whatsapp"),
      email: readCell(cells, "email"),
      birth_date: readCell(cells, "data_nascimento"),
      zip_code: readCell(cells, "cep"),
      street: readCell(cells, "endereco"),
      number: readCell(cells, "numero"),
      complement: readCell(cells, "complemento"),
      neighborhood: readCell(cells, "bairro"),
      city: readCell(cells, "cidade"),
      state: readCell(cells, "uf"),
      notes: readCell(cells, "observacoes"),
    });

    if (!parsed.success) {
      errorCount += 1;
      const messages = Array.from(new Set(parsed.error.issues.map((issue) => issue.message)));
      issues.push({
        rowNumber,
        externalRef: rawExternalRef,
        name: rawName || "—",
        kind: "ERROR",
        message: messages.join(" | "),
      });
      continue;
    }

    validRows.push(parsed.data);

    if (rawWarning) {
      warningCount += 1;
      issues.push({
        rowNumber,
        externalRef: parsed.data.external_ref,
        name: parsed.data.name,
        kind: "WARNING",
        message: rawWarning,
      });
    }
  }

  return {
    delimiter,
    headers,
    totalRows: records.length - 1,
    validRows,
    warningCount,
    errorCount,
    issues,
  };
}

export function splitIntoBatches<T>(items: readonly T[], batchSize = IMPORT_BATCH_SIZE): T[][] {
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new Error("Tamanho de lote inválido.");
  }
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += batchSize) {
    batches.push(items.slice(i, i + batchSize));
  }
  return batches;
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function buildImportIssuesCsv(issues: readonly CustomerImportPreviewIssue[]): string {
  const lines = [
    ["linha", "external_ref", "nome", "tipo_ocorrencia", "mensagem"],
    ...issues.map((issue) => [
      String(issue.rowNumber),
      issue.externalRef ?? "",
      issue.name,
      issue.kind === "ERROR" ? "ERRO" : "AVISO",
      issue.message,
    ]),
  ]
    .map((line) => line.map(escapeCsvCell).join(";"))
    .join("\r\n");

  return `\uFEFF${lines}`;
}

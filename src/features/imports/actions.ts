"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getSessionProfile } from "@/lib/auth";
import { getBusinessUnitContext } from "@/lib/business-units";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import {
  IMPORT_RPC_MAX_ROWS,
  customerImportFinalizeSchema,
  customerImportRowSchema,
  type CustomerImportRow,
} from "@/lib/validations/customer-import";

export type ImportRowReport = {
  row_number: number;
  external_ref: string | null;
  code: string;
  message: string;
};

export type ImportBatchActionResult =
  | {
      ok: true;
      inserted: number;
      alreadyImported: number;
      skippedDocument: number;
      errorsCount: number;
      rowErrors: ImportRowReport[];
    }
  | {
      ok: false;
      error: string;
    };

export type FinalizeImportActionResult =
  | { ok: true; jobId: string }
  | { ok: false; error: string };

const rawBatchSchema = z
  .array(z.unknown())
  .min(1, "O lote precisa de ao menos 1 linha.")
  .max(IMPORT_RPC_MAX_ROWS, `O lote deve ter no máximo ${IMPORT_RPC_MAX_ROWS} linhas.`);

type RpcBatchResponse = {
  inserted?: number;
  already_imported?: number;
  skipped_document?: number;
  errors_count?: number;
  row_errors?: ImportRowReport[];
};

export async function importCustomersBatchAction(rawRows: unknown): Promise<ImportBatchActionResult> {
  const profile = await getSessionProfile();
  if (!profile?.active) {
    return { ok: false, error: "Sessão inválida ou usuário inativo." };
  }

  const allowed = await can({}, "settings.manage");
  if (!allowed) {
    return { ok: false, error: "Você não possui permissão para importar clientes." };
  }

  const { current } = await getBusinessUnitContext();
  if (!current) {
    return { ok: false, error: "Selecione uma unidade operacional antes de importar." };
  }

  const batchShape = rawBatchSchema.safeParse(rawRows);
  if (!batchShape.success) {
    return {
      ok: false,
      error: batchShape.error.issues[0]?.message ?? "Lote de clientes inválido.",
    };
  }

  const validPayload: CustomerImportRow[] = [];
  const serverValidationErrors: ImportRowReport[] = [];

  batchShape.data.forEach((item, index) => {
    const parsed = customerImportRowSchema.safeParse(item);
    if (parsed.success) {
      validPayload.push(parsed.data);
      return;
    }

    const candidateRow =
      typeof item === "object" && item !== null && "row_number" in item
        ? Number((item as { row_number?: unknown }).row_number)
        : NaN;

    serverValidationErrors.push({
      row_number: Number.isInteger(candidateRow) && candidateRow > 0 ? candidateRow : index + 1,
      external_ref: null,
      code: "INVALID_ROW",
      message: "Linha inválida na validação do servidor.",
    });
  });

  if (validPayload.length === 0) {
    return {
      ok: true,
      inserted: 0,
      alreadyImported: 0,
      skippedDocument: 0,
      errorsCount: serverValidationErrors.length,
      rowErrors: serverValidationErrors,
    };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("import_customers_batch", {
    p_rows: validPayload,
    p_business_unit_id: current.id,
  });

  if (error) {
    return {
      ok: false,
      error: "Não foi possível gravar o lote de clientes. Verifique sua conexão e permissões.",
    };
  }

  const rpcData = (data ?? {}) as RpcBatchResponse;
  const rpcErrors = Array.isArray(rpcData.row_errors) ? rpcData.row_errors : [];
  const inserted = Number(rpcData.inserted ?? 0);

  if (inserted > 0) {
    revalidatePath("/clientes");
  }

  return {
    ok: true,
    inserted,
    alreadyImported: Number(rpcData.already_imported ?? 0),
    skippedDocument: Number(rpcData.skipped_document ?? 0),
    errorsCount: Number(rpcData.errors_count ?? 0) + serverValidationErrors.length,
    rowErrors: [...serverValidationErrors, ...rpcErrors],
  };
}

export async function finalizeCustomerImportAction(input: unknown): Promise<FinalizeImportActionResult> {
  const profile = await getSessionProfile();
  if (!profile?.active) {
    return { ok: false, error: "Sessão inválida ou usuário inativo." };
  }

  const allowed = await can({}, "settings.manage");
  if (!allowed) {
    return { ok: false, error: "Você não possui permissão para registrar importações." };
  }

  const { current } = await getBusinessUnitContext();
  if (!current) {
    return { ok: false, error: "Unidade operacional não selecionada." };
  }

  const parsed = customerImportFinalizeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Dados de resumo da importação inválidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("record_customer_import_job", {
    p_total_rows: parsed.data.totalRows,
    p_valid_rows: parsed.data.validRows,
    p_invalid_rows: parsed.data.invalidRows,
    p_inserted: parsed.data.inserted,
    p_already_imported: parsed.data.alreadyImported,
    p_skipped_document: parsed.data.skippedDocument,
    p_errors: parsed.data.errors,
    p_status: parsed.data.status,
    p_business_unit_id: current.id,
  });

  if (error || !data) {
    return { ok: false, error: "Importação concluída, mas não foi possível registrar o histórico." };
  }

  revalidatePath("/clientes");
  revalidatePath("/configuracoes/importacao");
  revalidatePath("/auditoria");

  return { ok: true, jobId: data };
}

"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck,
  RefreshCw,
  TableProperties,
  Upload,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  buildImportIssuesCsv,
  parseAndValidateCustomerCsv,
  splitIntoBatches,
  type CustomerCsvValidationResult,
} from "@/lib/imports/customer-csv";
import {
  IMPORT_BATCH_SIZE,
  IMPORT_MAX_FILE_BYTES,
} from "@/lib/validations/customer-import";
import {
  finalizeCustomerImportAction,
  importCustomersBatchAction,
  type ImportRowReport,
} from "./actions";

export type RecentImportJob = {
  id: string;
  status: string;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  created_at: string;
};

type WizardStep = 1 | 2 | 3;

type ExecutionSummary = {
  running: boolean;
  currentBatch: number;
  totalBatches: number;
  processedRows: number;
  totalToProcess: number;
  inserted: number;
  alreadyImported: number;
  skippedDocument: number;
  errorsCount: number;
  rowErrors: ImportRowReport[];
  fatalError?: string;
  auditWarning?: string;
  completed: boolean;
};

const STEP_CARDS = [
  { step: 1 as const, Icon: Upload, title: "1. Upload", text: "CSV UTF-8 até 50 MB (; ou ,)" },
  { step: 2 as const, Icon: TableProperties, title: "2. Validação", text: "Prévia e checagem sem gravar" },
  { step: 3 as const, Icon: FileCheck, title: "3. Confirmação", text: "Gravação em lotes de 200" },
] as const;

export function CustomerImportWizard({
  unitName,
  recentJobs,
}: {
  unitName: string;
  recentJobs: RecentImportJob[];
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<WizardStep>(1);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [validation, setValidation] = useState<CustomerCsvValidationResult | null>(null);
  const [execution, setExecution] = useState<ExecutionSummary | null>(null);

  async function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    setFileError(null);
    setExecution(null);

    if (file.size > IMPORT_MAX_FILE_BYTES) {
      setFileError("O arquivo excede o limite de 50 MB.");
      event.target.value = "";
      return;
    }

    if (!file.name.toLowerCase().endsWith(".csv") && file.type && !file.type.includes("csv") && !file.type.includes("text")) {
      setFileError("Selecione um arquivo CSV válido (.csv).");
      event.target.value = "";
      return;
    }

    setParsing(true);
    try {
      const content = await file.text();
      const result = parseAndValidateCustomerCsv(content);
      if (result.structureError) {
        setFileError(result.structureError);
        setValidation(null);
        setStep(1);
        return;
      }
      if (result.totalRows === 0) {
        setFileError("O CSV possui apenas cabeçalho e nenhuma linha de dados.");
        setValidation(null);
        setStep(1);
        return;
      }
      setFileName(file.name);
      setValidation(result);
      setStep(2);
    } catch {
      setFileError("Não foi possível ler o arquivo selecionado.");
    } finally {
      setParsing(false);
      event.target.value = "";
    }
  }

  function handleReset() {
    setStep(1);
    setFileName(null);
    setFileError(null);
    setValidation(null);
    setExecution(null);
  }

  function handleDownloadErrorsCsv() {
    if (!validation) return;
    const errorIssues = validation.issues.filter((issue) => issue.kind === "ERROR");
    if (errorIssues.length === 0) return;

    const csv = buildImportIssuesCsv(errorIssues);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "erros-importacao-clientes.csv";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function runImport() {
    if (!validation || validation.validRows.length === 0) return;

    const batches = splitIntoBatches(validation.validRows, IMPORT_BATCH_SIZE);
    setStep(3);

    const state: ExecutionSummary = {
      running: true,
      currentBatch: 0,
      totalBatches: batches.length,
      processedRows: 0,
      totalToProcess: validation.validRows.length,
      inserted: 0,
      alreadyImported: 0,
      skippedDocument: 0,
      errorsCount: 0,
      rowErrors: [],
      completed: false,
    };
    setExecution({ ...state });

    for (let i = 0; i < batches.length; i += 1) {
      const batch = batches[i];
      state.currentBatch = i + 1;
      setExecution({ ...state });

      const result = await importCustomersBatchAction(batch);
      if (!result.ok) {
        state.running = false;
        state.fatalError = result.error;
        setExecution({ ...state });

        await finalizeCustomerImportAction({
          totalRows: validation.totalRows,
          validRows: validation.validRows.length,
          invalidRows: validation.errorCount,
          inserted: state.inserted,
          alreadyImported: state.alreadyImported,
          skippedDocument: state.skippedDocument,
          status: "FAILED",
          errors: [
            ...state.rowErrors.slice(0, 99).map((e) => ({
              row_number: e.row_number,
              code: e.code,
              message: e.message,
            })),
            { row_number: null, code: "BATCH_FAILED", message: result.error.slice(0, 160) },
          ],
        });
        return;
      }

      state.processedRows += batch.length;
      state.inserted += result.inserted;
      state.alreadyImported += result.alreadyImported;
      state.skippedDocument += result.skippedDocument;
      state.errorsCount += result.errorsCount;
      if (result.rowErrors.length > 0) {
        state.rowErrors.push(...result.rowErrors);
      }
      setExecution({ ...state });
    }

    const csvInvalidSummary = validation.issues
      .filter((issue) => issue.kind === "ERROR")
      .slice(0, 50)
      .map((issue) => ({
        row_number: issue.rowNumber,
        code: "CSV_VALIDATION",
        message: issue.message.slice(0, 160),
      }));

    const rpcSummary = state.rowErrors.slice(0, 50).map((err) => ({
      row_number: err.row_number,
      code: err.code,
      message: err.message.slice(0, 160),
    }));

    const auditResult = await finalizeCustomerImportAction({
      totalRows: validation.totalRows,
      validRows: validation.validRows.length,
      invalidRows: validation.errorCount,
      inserted: state.inserted,
      alreadyImported: state.alreadyImported,
      skippedDocument: state.skippedDocument,
      status: "COMPLETED",
      errors: [...csvInvalidSummary, ...rpcSummary].slice(0, 100),
    });

    state.running = false;
    state.completed = true;
    if (!auditResult.ok) {
      state.auditWarning = auditResult.error;
    }
    setExecution({ ...state });
  }

  const previewIssues = validation?.issues.slice(0, 50) ?? [];
  const progressPercent = execution && execution.totalToProcess > 0
    ? Math.round((execution.processedRows / execution.totalToProcess) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-3">
        {STEP_CARDS.map(({ step: cardStep, Icon, title, text }) => {
          const active = step === cardStep;
          const done = step > cardStep || (cardStep === 3 && Boolean(execution?.completed));
          return (
            <Card
              key={title}
              className={`p-5 transition ${
                active ? "border-primary ring-primary/20 ring-2" : done ? "border-emerald-300" : ""
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`h-5 w-5 ${done ? "text-emerald-600" : "text-primary"}`} />
                {done && <Badge tone="success">Concluído</Badge>}
                {active && !done && <Badge tone="warning">Etapa atual</Badge>}
              </div>
              <h2 className="mt-4 font-semibold">{title}</h2>
              <p className="text-muted mt-1 text-sm">{text}</p>
            </Card>
          );
        })}
      </div>

      {step === 1 && (
        <Card className="border-dashed p-8 text-center sm:p-10">
          <Upload className="mx-auto h-8 w-8 text-slate-400" />
          <h2 className="mt-4 font-semibold">Selecione o arquivo CSV de clientes</h2>
          <p className="text-muted mt-1 text-sm">
            Nenhum registro será gravado antes da validação e confirmação. Destino ativo: <strong>{unitName}</strong>.
          </p>
          <p className="text-muted mx-auto mt-2 max-w-2xl text-xs">
            Colunas esperadas: external_ref, tipo (PERSON|COMPANY), nome, razao_social, documento, inscricao_estadual,
            telefone, whatsapp, email, data_nascimento (AAAA-MM-DD), cep, endereco, numero, bairro, cidade, uf,
            observacoes e avisos.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleFileChange}
            className="sr-only"
            aria-label="Selecionar arquivo CSV de clientes"
          />

          <div className="mt-5 flex justify-center">
            <Button
              type="button"
              disabled={parsing}
              onClick={() => fileInputRef.current?.click()}
            >
              {parsing ? "Lendo arquivo…" : "Selecionar arquivo CSV"}
            </Button>
          </div>

          {fileError && (
            <p className="mx-auto mt-4 max-w-xl rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              {fileError}
            </p>
          )}
        </Card>
      )}

      {step === 2 && validation && (
        <div className="space-y-5">
          <Card className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <p className="text-muted text-xs font-semibold tracking-wide uppercase">Prévia sem gravação</p>
                <h2 className="mt-1 text-lg font-semibold">{fileName}</h2>
                <p className="text-muted mt-1 text-sm">
                  Delimitador detectado: <code>{validation.delimiter}</code> · Unidade de destino:{" "}
                  <strong>{unitName}</strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="secondary" onClick={handleReset}>
                  Trocar arquivo
                </Button>
                {validation.errorCount > 0 && (
                  <Button type="button" variant="secondary" onClick={handleDownloadErrorsCsv}>
                    <Download className="h-4 w-4" />
                    Baixar CSV de erros
                  </Button>
                )}
                <Button
                  type="button"
                  disabled={validation.validRows.length === 0}
                  onClick={runImport}
                >
                  Confirmar importação ({validation.validRows.length})
                </Button>
              </div>
            </div>

            <div className="mt-6 grid gap-4 sm:grid-cols-4">
              <MetricBox label="Total de linhas" value={validation.totalRows} />
              <MetricBox label="Válidas para gravar" value={validation.validRows.length} tone="success" />
              <MetricBox label="Com aviso (informativo)" value={validation.warningCount} tone="warning" />
              <MetricBox label="Com erro (não serão gravadas)" value={validation.errorCount} tone="danger" />
            </div>
          </Card>

          <Card className="overflow-hidden">
            <div className="border-b px-5 py-4">
              <h3 className="font-semibold">Ocorrências na prévia</h3>
              <p className="text-muted text-xs">
                {validation.issues.length === 0
                  ? "Nenhum erro ou aviso encontrado. Todas as linhas estão prontas para importação."
                  : `Exibindo ${previewIssues.length} de ${validation.issues.length} ocorrências (erros e avisos). A coluna avisos é apenas informativa e não será gravada.`}
              </p>
            </div>
            {previewIssues.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-slate-50 text-xs text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-3">Linha</th>
                      <th className="px-4 py-3">Referência</th>
                      <th className="px-4 py-3">Nome</th>
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3">Detalhe</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {previewIssues.map((issue, index) => (
                      <tr key={`${issue.rowNumber}-${issue.kind}-${index}`}>
                        <td className="px-4 py-3 font-mono text-xs">{issue.rowNumber}</td>
                        <td className="px-4 py-3 font-mono text-xs">{issue.externalRef ?? "—"}</td>
                        <td className="px-4 py-3">{issue.name}</td>
                        <td className="px-4 py-3">
                          <Badge tone={issue.kind === "ERROR" ? "danger" : "warning"}>
                            {issue.kind === "ERROR" ? "Erro" : "Aviso"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{issue.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {step === 3 && execution && (
        <div className="space-y-5">
          <Card className="p-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  {execution.running ? (
                    <RefreshCw className="text-primary h-5 w-5 animate-spin" />
                  ) : execution.fatalError ? (
                    <XCircle className="h-5 w-5 text-red-600" />
                  ) : (
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  )}
                  <h2 className="text-lg font-semibold">
                    {execution.running
                      ? "Importando clientes em lotes…"
                      : execution.fatalError
                        ? "Importação interrompida"
                        : "Importação concluída"}
                  </h2>
                </div>
                <p className="text-muted mt-1 text-sm">
                  Lote {execution.currentBatch} de {execution.totalBatches} · {execution.processedRows} de{" "}
                  {execution.totalToProcess} linhas válidas processadas ({progressPercent}%)
                </p>
              </div>
              {!execution.running && (
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" onClick={handleReset}>
                    Nova importação
                  </Button>
                  <Button type="button" variant="secondary" onClick={runImport}>
                    <RefreshCw className="h-4 w-4" />
                    Reexecutar (idempotente)
                  </Button>
                  <Link
                    href="/clientes"
                    className="bg-primary hover:bg-primary-dark inline-flex h-10 items-center rounded-lg px-4 text-sm font-semibold text-white transition"
                  >
                    Ver clientes
                  </Link>
                </div>
              )}
            </div>

            <div className="mt-4 h-3 w-full overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
              <div
                className="bg-primary h-full transition-all duration-200"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            {execution.fatalError && (
              <p className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
                {execution.fatalError}
              </p>
            )}

            {execution.auditWarning && (
              <p className="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {execution.auditWarning}
              </p>
            )}

            <div className="mt-6 grid gap-4 sm:grid-cols-4">
              <MetricBox label="Inseridos" value={execution.inserted} tone="success" />
              <MetricBox label="Já importados (idempotente)" value={execution.alreadyImported} />
              <MetricBox label="Pulados por documento" value={execution.skippedDocument} tone="warning" />
              <MetricBox label="Com erro no lote" value={execution.errorsCount} tone="danger" />
            </div>
          </Card>

          {execution.rowErrors.length > 0 && (
            <Card className="overflow-hidden">
              <div className="border-b px-5 py-4">
                <h3 className="font-semibold">Linhas puladas ou com erro no processamento</h3>
                <p className="text-muted text-xs">
                  Exibindo {Math.min(50, execution.rowErrors.length)} de {execution.rowErrors.length} ocorrências.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b bg-slate-50 text-xs text-slate-600 uppercase">
                    <tr>
                      <th className="px-4 py-3">Linha</th>
                      <th className="px-4 py-3">Referência</th>
                      <th className="px-4 py-3">Código</th>
                      <th className="px-4 py-3">Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {execution.rowErrors.slice(0, 50).map((item, idx) => (
                      <tr key={`${item.row_number}-${item.code}-${idx}`}>
                        <td className="px-4 py-3 font-mono text-xs">{item.row_number}</td>
                        <td className="px-4 py-3 font-mono text-xs">{item.external_ref ?? "—"}</td>
                        <td className="px-4 py-3">
                          <Badge tone={item.code === "DOCUMENT_EXISTS" ? "warning" : "danger"}>{item.code}</Badge>
                        </td>
                        <td className="px-4 py-3 text-slate-700">{item.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      )}

      {recentJobs.length > 0 && (
        <Card className="overflow-hidden">
          <div className="border-b px-5 py-4">
            <h3 className="font-semibold">Histórico recente de importações de clientes</h3>
          </div>
          <div className="divide-y">
            {recentJobs.map((job) => (
              <div key={job.id} className="flex flex-wrap items-center justify-between gap-4 px-5 py-3 text-sm">
                <div>
                  <p className="font-medium">
                    {job.total_rows} linhas · {job.valid_rows} válidas · {job.invalid_rows} inválidas
                  </p>
                  <p className="text-muted text-xs">
                    {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(
                      new Date(job.created_at),
                    )}
                  </p>
                </div>
                <Badge tone={job.status === "COMPLETED" ? "success" : "danger"}>{job.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}

function MetricBox({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: number;
  tone?: "neutral" | "success" | "warning" | "danger";
}) {
  const toneClass = {
    neutral: "text-slate-900",
    success: "text-emerald-700",
    warning: "text-amber-700",
    danger: "text-red-700",
  }[tone];

  return (
    <div className="rounded-lg border p-4">
      <p className="text-muted text-xs font-semibold tracking-wide uppercase">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${toneClass}`}>{value}</p>
    </div>
  );
}

import Link from "next/link";
import { Download, Plus } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader } from "@/components/shared/page-header";
import { Pagination } from "@/components/shared/pagination";
import { Card } from "@/components/ui/card";
import { getMyPermissionSet, requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { hasPermissionRequirement } from "@/lib/route-access";
import { formatCurrency } from "@/lib/utils";
import { todayIsoSaoPaulo } from "@/features/receipts/format-receipt-date";
import { listReceipts } from "@/features/receipts/queries";
import { ReceiptsTable } from "@/features/receipts/receipts-table";

export const metadata = { title: "Recibos de venda" };

export default async function ReceiptsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    from?: string;
    to?: string;
    status?: string;
    page?: string;
  }>;
}) {
  await requireAccess("receipt.view");
  const [query, { current }, permSet] = await Promise.all([
    searchParams,
    getBusinessUnitContext(),
    getMyPermissionSet(),
  ]);

  if (!current || current.type !== "TECHNICAL_ASSISTANCE") {
    return (
      <>
        <PageHeader title="Recibos de venda" />
        <Card className="p-10">
          <EmptyState
            title="Disponível apenas na Assistência Técnica"
            description="Selecione a unidade operacional Assistência Técnica para consultar e emitir recibos."
          />
        </Card>
      </>
    );
  }

  const today = todayIsoSaoPaulo();
  const defaultFrom = `${today.slice(0, 7)}-01`;
  const from = query.from && /^\d{4}-\d{2}-\d{2}$/.test(query.from) ? query.from : defaultFrom;
  const to = query.to && /^\d{4}-\d{2}-\d{2}$/.test(query.to) ? query.to : today;
  const status =
    query.status === "ISSUED" || query.status === "CANCELLED" ? query.status : "ALL";
  const q = query.q?.trim() ?? "";
  const page = Math.max(1, Number(query.page) || 1);

  const canCreate = permSet.has("receipt.create");
  const canCancel = permSet.has("receipt.cancel");
  const canExportCsv = permSet.has("report.view");
  const canViewRevenue = hasPermissionRequirement(permSet, ["finance.view", "report.view"]);

  const data = await listReceipts({
    businessUnitId: current.id,
    q,
    from,
    to,
    status,
    page,
    canViewRevenue,
  });

  return (
    <>
      <PageHeader
        title="Recibos de venda"
        description="Emissão rápida, impressão A4/térmica e histórico de aparelhos e produtos."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {canExportCsv && (
              <a
                href={`/api/relatorios/assistencia/recibos.csv?from=${from}&to=${to}&status=${status}`}
                className="border-border bg-card hover:bg-surface-elevated inline-flex h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition"
              >
                <Download className="h-4 w-4" />
                Exportar CSV
              </a>
            )}
            {canCreate && (
              <Link
                href="/recibos/novo"
                className="bg-primary hover:bg-primary-dark inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-white transition"
              >
                <Plus className="h-4 w-4" />
                Novo recibo
              </Link>
            )}
          </div>
        }
      />

      {canViewRevenue && (
        <section className="grid gap-4 sm:grid-cols-3">
          <Card className="p-4">
            <p className="text-muted text-xs font-semibold uppercase">Total emitido no período</p>
            <p className="mt-1.5 text-2xl font-black tabular-nums">
              {formatCurrency(data.periodSummary.totalIssued)}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-muted text-xs font-semibold uppercase">Recibos emitidos</p>
            <p className="mt-1.5 text-2xl font-black tabular-nums">
              {data.periodSummary.countIssued}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-muted text-xs font-semibold uppercase">Cancelados no período</p>
            <p className="mt-1.5 text-2xl font-black tabular-nums">
              {data.periodSummary.countCancelled}
            </p>
          </Card>
        </section>
      )}

      <Card>
        <form className="grid gap-3 border-b p-4 sm:grid-cols-[1fr_150px_150px_150px_auto]">
          <input
            type="search"
            name="q"
            defaultValue={q}
            placeholder="Buscar por número, cliente, CPF ou IMEI..."
            className="h-10 rounded-lg border px-3 text-sm outline-none focus:border-primary"
          />
          <input
            type="date"
            name="from"
            defaultValue={from}
            aria-label="Data inicial"
            className="h-10 rounded-lg border px-3 text-sm outline-none focus:border-primary"
          />
          <input
            type="date"
            name="to"
            defaultValue={to}
            aria-label="Data final"
            className="h-10 rounded-lg border px-3 text-sm outline-none focus:border-primary"
          />
          <select
            name="status"
            defaultValue={status}
            aria-label="Status"
            className="h-10 rounded-lg border px-3 text-sm outline-none focus:border-primary"
          >
            <option value="ALL">Todos os status</option>
            <option value="ISSUED">Emitidos</option>
            <option value="CANCELLED">Cancelados</option>
          </select>
          <button
            type="submit"
            className="bg-primary hover:bg-primary-dark h-10 rounded-lg px-4 text-sm font-semibold text-white transition"
          >
            Filtrar
          </button>
        </form>

        <ReceiptsTable
          receipts={data.receipts}
          canCreate={canCreate}
          canCancel={canCancel}
        />

        <Pagination
          page={data.page}
          total={data.total}
          q={q}
          extraParams={{ from, to, status }}
        />
      </Card>
    </>
  );
}

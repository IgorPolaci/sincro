import type { ReactNode } from "react";
import { EmptyState } from "@/components/shared/empty-state";

export type ReportTableColumn<T> = {
  key: string;
  header: string;
  align?: "left" | "right";
  render: (row: T) => ReactNode;
};

type ReportTableProps<T> = {
  title: string;
  subtitle?: string;
  columns: ReadonlyArray<ReportTableColumn<T>>;
  rows: ReadonlyArray<T>;
  getRowKey: (row: T) => string;
  emptyTitle?: string;
  emptyDescription?: string;
};

export function ReportTable<T>({
  title,
  subtitle,
  columns,
  rows,
  getRowKey,
  emptyTitle = "Nenhum registro no período",
  emptyDescription = "Ajuste os filtros para exibir os resultados.",
}: ReportTableProps<T>) {
  return (
    <section className="bg-card border-border overflow-hidden rounded-2xl border shadow-sm">
      <div className="border-border border-b px-4 py-3.5 sm:px-5">
        <h2 className="text-foreground text-sm font-bold sm:text-base">{title}</h2>
        {subtitle && <p className="text-muted mt-0.5 text-xs">{subtitle}</p>}
      </div>

      {rows.length === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-border bg-surface-elevated text-muted border-b text-xs font-semibold tracking-wider uppercase">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    className={`px-4 py-3 whitespace-nowrap ${
                      col.align === "right" ? "text-right" : "text-left"
                    }`}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-border divide-y">
              {rows.map((row) => (
                <tr key={getRowKey(row)} className="hover:bg-surface-elevated/50 transition-colors">
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-3 text-xs sm:text-sm ${
                        col.align === "right" ? "text-right tabular-nums" : "text-left"
                      }`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

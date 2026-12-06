"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Filter, RotateCcw } from "lucide-react";

type TechnicianOption = {
  id: string;
  name: string;
};

type ReportFiltersProps = {
  technicians: ReadonlyArray<TechnicianOption>;
  defaultFrom: string;
  defaultTo: string;
};

export function ReportFilters({
  technicians,
  defaultFrom,
  defaultTo,
}: ReportFiltersProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const currentFrom = searchParams.get("from") ?? defaultFrom;
  const currentTo = searchParams.get("to") ?? defaultTo;
  const currentTech = searchParams.get("tecnico") ?? "";
  const hasCustomFilters =
    Boolean(searchParams.get("from")) ||
    Boolean(searchParams.get("to")) ||
    Boolean(currentTech);

  return (
    <form
      key={`${currentFrom}|${currentTo}|${currentTech}`}
      method="GET"
      action={pathname}
      className="border-border bg-card grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
    >
      <label className="text-foreground space-y-1.5 text-xs font-semibold">
        <span>De</span>
        <input
          name="from"
          type="date"
          defaultValue={currentFrom}
          className="border-border bg-surface text-foreground focus:border-primary h-9 w-full rounded-lg border px-3 text-xs outline-none"
        />
      </label>

      <label className="text-foreground space-y-1.5 text-xs font-semibold">
        <span>Até</span>
        <input
          name="to"
          type="date"
          defaultValue={currentTo}
          className="border-border bg-surface text-foreground focus:border-primary h-9 w-full rounded-lg border px-3 text-xs outline-none"
        />
      </label>

      <label className="text-foreground space-y-1.5 text-xs font-semibold">
        <span>Técnico</span>
        <select
          name="tecnico"
          defaultValue={currentTech}
          className="border-border bg-surface text-foreground focus:border-primary h-9 w-full rounded-lg border px-3 text-xs outline-none"
        >
          <option value="">Todos os técnicos</option>
          <option value="none">Sem técnico</option>
          {technicians.map((tech) => (
            <option key={tech.id} value={tech.id}>
              {tech.name}
            </option>
          ))}
        </select>
      </label>

      <div className="flex items-center gap-2">
        <button
          type="submit"
          className="bg-primary hover:bg-primary-dark inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-xs font-semibold text-white transition-colors"
        >
          <Filter className="h-3.5 w-3.5" />
          Aplicar
        </button>

        {hasCustomFilters && (
          <Link
            href={pathname}
            title="Voltar para o mês atual"
            className="border-border bg-surface-elevated text-muted hover:text-foreground inline-flex h-9 items-center gap-1 rounded-lg border px-3 text-xs font-medium transition-colors"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Mês atual
          </Link>
        )}
      </div>
    </form>
  );
}

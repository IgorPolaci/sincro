"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { KanbanSquare, RefreshCw, Timer, Tv, UserCheck } from "lucide-react";

type MonitoringToolbarProps = {
  technicians: ReadonlyArray<{ id: string; name: string }>;
  selectedTechnician: string | null;
  renderedAtLabel: string;
};

export function MonitoringToolbar({
  technicians,
  selectedTechnician,
  renderedAtLabel,
}: MonitoringToolbarProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [autoRefresh, setAutoRefresh] = useState(false);

  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        router.refresh();
      }
    }, 60_000);
    return () => window.clearInterval(id);
  }, [autoRefresh, router]);

  function handleTechnicianChange(value: string) {
    startTransition(() => {
      if (!value) {
        router.replace("/monitoramento");
      } else {
        router.replace(`/monitoramento?tecnico=${encodeURIComponent(value)}`);
      }
    });
  }

  function handleManualRefresh() {
    startTransition(() => {
      router.refresh();
    });
  }

  const boardHref = selectedTechnician
    ? `/ordens-de-servico?tecnico=${encodeURIComponent(selectedTechnician)}`
    : "/ordens-de-servico";

  return (
    <div className="bg-card border-border mb-5 flex flex-col gap-3 rounded-2xl border p-3.5 shadow-xl shadow-black/20 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <label className="text-muted flex items-center gap-2 text-xs font-medium">
          <UserCheck className="text-primary h-4 w-4 shrink-0" />
          <span className="sr-only sm:not-sr-only">Técnico:</span>
          <select
            aria-label="Filtrar monitoramento por técnico"
            value={selectedTechnician ?? ""}
            disabled={isPending}
            onChange={(event) => handleTechnicianChange(event.target.value)}
            className="border-border bg-surface text-foreground focus:border-primary h-9 rounded-lg border px-2.5 text-xs font-semibold outline-none disabled:opacity-60"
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

        <span
          className="border-border bg-surface text-muted inline-flex h-9 items-center rounded-lg border px-2.5 text-[11px] font-medium tabular-nums"
          title="Horário da última atualização dos dados"
        >
          Atualizado às {renderedAtLabel}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleManualRefresh}
          disabled={isPending}
          className="border-border bg-surface-elevated text-foreground hover:border-primary/50 hover:text-primary inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isPending ? "animate-spin" : ""}`} />
          Atualizar
        </button>

        <button
          type="button"
          aria-pressed={autoRefresh}
          onClick={() => setAutoRefresh((prev) => !prev)}
          className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors ${
            autoRefresh
              ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
              : "border-border bg-surface text-muted hover:text-foreground"
          }`}
        >
          <Timer className="h-3.5 w-3.5" />
          Auto 60s
        </button>

        <Link
          href="/tv"
          className="border-border bg-surface-elevated text-foreground hover:border-primary/50 hover:text-primary inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
        >
          <Tv className="h-3.5 w-3.5" />
          Modo TV
        </Link>

        <Link
          href={boardHref}
          className="bg-primary text-primary-foreground hover:bg-primary-dark inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors"
        >
          <KanbanSquare className="h-3.5 w-3.5" />
          Quadro O.S.
        </Link>
      </div>
    </div>
  );
}

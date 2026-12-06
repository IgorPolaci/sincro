"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LayoutGrid, List } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  BOARD_VIEW_STORAGE_KEY,
  buildBoardHref,
  type BoardViewMode,
} from "./board-utils";
import type { BoardQuickFilter, FunnelGroupId } from "./dashboard-config";

type ViewToggleProps = {
  currentView: BoardViewMode;
  hasExplicitViewParam: boolean;
  q?: string;
  status?: string;
  grupo?: FunnelGroupId;
  filtro?: BoardQuickFilter;
  tecnico?: string;
};

function savePreferredView(view: BoardViewMode) {
  try {
    window.localStorage.setItem(BOARD_VIEW_STORAGE_KEY, view);
  } catch {
    // Ignore storage errors (private mode / SSR / disabled storage)
  }
}

export function ViewToggle({
  currentView,
  hasExplicitViewParam,
  q,
  status,
  grupo,
  filtro,
  tecnico,
}: ViewToggleProps) {
  const router = useRouter();

  useEffect(() => {
    if (hasExplicitViewParam) {
      savePreferredView(currentView);
      return;
    }

    try {
      const stored = window.localStorage.getItem(BOARD_VIEW_STORAGE_KEY);
      if (stored === "list" && currentView !== "list") {
        router.replace(buildBoardHref({ view: "list", q, status, grupo, filtro, tecnico }));
      }
    } catch {
      // Ignore storage access failures
    }
  }, [currentView, filtro, grupo, hasExplicitViewParam, q, router, status, tecnico]);

  const kanbanHref = buildBoardHref({ view: "kanban", q, status, grupo, filtro, tecnico });
  const listHref = buildBoardHref({ view: "list", q, status, grupo, filtro, tecnico });

  return (
    <nav
      aria-label="Modo de visualização"
      className="border-border bg-surface-elevated inline-flex h-9 items-center rounded-lg border p-0.5"
    >
      <Link
        href={kanbanHref}
        onClick={() => savePreferredView("kanban")}
        aria-current={currentView === "kanban" ? "page" : undefined}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors",
          currentView === "kanban"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted hover:text-foreground",
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        Quadro
      </Link>
      <Link
        href={listHref}
        onClick={() => savePreferredView("list")}
        aria-current={currentView === "list" ? "page" : undefined}
        className={cn(
          "inline-flex h-8 items-center gap-1.5 rounded-md px-3 text-xs font-semibold transition-colors",
          currentView === "list"
            ? "bg-card text-foreground shadow-sm"
            : "text-muted hover:text-foreground",
        )}
      >
        <List className="h-3.5 w-3.5" />
        Lista
      </Link>
    </nav>
  );
}

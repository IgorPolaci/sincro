"use client";

import { useCallback, useSyncExternalStore } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, X } from "lucide-react";
import type { DashboardAlert } from "@/features/service-orders/dashboard-utils";

const DISMISS_STORAGE_KEY = "sincro:home-alert-dismissed";
const DISMISS_EVENT = "sincro:home-alert-dismiss-change";

function subscribeDismissed(callback: () => void) {
  window.addEventListener(DISMISS_EVENT, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(DISMISS_EVENT, callback);
    window.removeEventListener("storage", callback);
  };
}

function getDismissedSnapshot(): string | null {
  try {
    return window.sessionStorage.getItem(DISMISS_STORAGE_KEY);
  } catch {
    return null;
  }
}

function getServerDismissedSnapshot(): string | null {
  return "__ssr__";
}

export function AlertBanner({ alert }: { alert: DashboardAlert }) {
  const currentKey = `${alert.id}:${alert.count}`;
  const dismissedKey = useSyncExternalStore(
    subscribeDismissed,
    getDismissedSnapshot,
    getServerDismissedSnapshot,
  );

  const handleDismiss = useCallback(() => {
    try {
      window.sessionStorage.setItem(DISMISS_STORAGE_KEY, currentKey);
      window.dispatchEvent(new Event(DISMISS_EVENT));
    } catch {
      // Ignore storage write failures
    }
  }, [currentKey]);

  if (dismissedKey === "__ssr__" || dismissedKey === currentKey) {
    return null;
  }

  const isRed = alert.severity === "red";

  return (
    <div
      role="status"
      className={`mb-4 flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2 text-xs font-medium ${
        isRed
          ? "border-red-500/40 bg-red-500/10 text-red-200"
          : "border-amber-500/40 bg-amber-500/10 text-amber-200"
      }`}
    >
      <Link
        href={alert.href}
        className="flex min-w-0 flex-1 items-center gap-2 hover:underline"
      >
        <AlertTriangle
          className={`h-3.5 w-3.5 shrink-0 ${
            isRed ? "text-red-400" : "text-amber-400"
          }`}
        />
        <span className="truncate font-semibold">{alert.text}</span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 opacity-75" />
      </Link>

      <button
        type="button"
        onClick={handleDismiss}
        aria-label="Dispensar alerta nesta sessão"
        className="text-muted hover:text-foreground inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md transition-colors"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

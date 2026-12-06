"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { ASSISTANCE_REPORT_TABS } from "./filters";

export function ReportTabs() {
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const preserved = new URLSearchParams();
  for (const key of ["from", "to", "tecnico"]) {
    const val = searchParams.get(key);
    if (val) preserved.set(key, val);
  }
  const query = preserved.toString();

  return (
    <nav
      aria-label="Relatórios da Assistência Técnica"
      className="border-border bg-card flex gap-1.5 overflow-x-auto rounded-xl border p-1.5"
    >
      {ASSISTANCE_REPORT_TABS.map((tab) => {
        const isActive = pathname === tab.href;
        const href = query ? `${tab.href}?${query}` : tab.href;

        return (
          <Link
            key={tab.id}
            href={href}
            aria-current={isActive ? "page" : undefined}
            className={`inline-flex h-9 shrink-0 items-center rounded-lg border px-3 text-xs font-semibold whitespace-nowrap transition-colors ${
              isActive
                ? "border-primary bg-primary/15 text-primary"
                : "text-muted hover:bg-surface-elevated hover:text-foreground border-transparent"
            }`}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

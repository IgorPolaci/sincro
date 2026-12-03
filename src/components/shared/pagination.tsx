import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";

type PaginationProps = {
  page: number;
  total: number;
  pageSize?: number;
  q?: string;
  extraParams?: Record<string, string | undefined>;
};

export function Pagination({ page, total, pageSize = 25, q, extraParams }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));

  const href = (next: number) => {
    const search = new URLSearchParams();
    search.set("page", String(next));
    if (q) {
      search.set("q", q);
    }
    if (extraParams) {
      for (const [key, value] of Object.entries(extraParams)) {
        if (value !== undefined && value !== "" && key !== "page" && key !== "q") {
          search.set(key, value);
        }
      }
    }
    return `?${search.toString()}`;
  };

  return (
    <div className="border-border bg-card flex items-center justify-between border-t px-5 py-3 text-sm">
      <span className="text-muted">
        {total} registro{total === 1 ? "" : "s"}
      </span>
      <div className="flex items-center gap-2">
        <Link
          aria-disabled={page <= 1}
          className="border-border rounded-lg border p-2 aria-disabled:pointer-events-none aria-disabled:opacity-40"
          href={href(page - 1)}
        >
          <ChevronLeft className="h-4 w-4" />
        </Link>
        <span>
          {page} de {pages}
        </span>
        <Link
          aria-disabled={page >= pages}
          className="border-border rounded-lg border p-2 aria-disabled:pointer-events-none aria-disabled:opacity-40"
          href={href(page + 1)}
        >
          <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
    </div>
  );
}

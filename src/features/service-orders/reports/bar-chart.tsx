import { EmptyState } from "@/components/shared/empty-state";

export type BarSeriesTone = "emerald" | "red" | "amber" | "cyan" | "primary" | "muted";

export type BarChartSegment = {
  key: string;
  label: string;
  value: number;
  tone: BarSeriesTone;
};

export type BarChartItem = {
  key: string;
  label: string;
  segments: ReadonlyArray<BarChartSegment>;
};

type BarChartProps = {
  title: string;
  subtitle?: string;
  items: ReadonlyArray<BarChartItem>;
  emptyTitle?: string;
  emptyDescription?: string;
};

const TONE_BG: Record<BarSeriesTone, string> = {
  emerald: "bg-emerald-400",
  red: "bg-red-400",
  amber: "bg-amber-400",
  cyan: "bg-cyan-400",
  primary: "bg-primary",
  muted: "bg-slate-400",
};

export function BarChart({
  title,
  subtitle,
  items,
  emptyTitle = "Sem dados no período",
  emptyDescription = "Ajuste as datas ou filtros para visualizar a série.",
}: BarChartProps) {
  const totals = items.map((item) =>
    item.segments.reduce((sum, seg) => sum + Math.max(0, seg.value), 0),
  );
  const maxTotal = totals.reduce((max, val) => Math.max(max, val), 0);

  const legendEntries = new Map<string, { label: string; tone: BarSeriesTone }>();
  for (const item of items) {
    for (const seg of item.segments) {
      if (!legendEntries.has(seg.key)) {
        legendEntries.set(seg.key, { label: seg.label, tone: seg.tone });
      }
    }
  }

  return (
    <section className="bg-card border-border rounded-2xl border p-4 shadow-sm sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-foreground text-sm font-bold sm:text-base">{title}</h2>
          {subtitle && <p className="text-muted text-xs">{subtitle}</p>}
        </div>

        {legendEntries.size > 0 && (
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {Array.from(legendEntries.entries()).map(([key, entry]) => (
              <span key={key} className="text-muted inline-flex items-center gap-1.5">
                <span className={`h-2.5 w-2.5 rounded-sm ${TONE_BG[entry.tone]}`} />
                {entry.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {items.length === 0 || maxTotal === 0 ? (
        <EmptyState title={emptyTitle} description={emptyDescription} />
      ) : (
        <div className="space-y-3">
          {items.map((item, idx) => {
            const total = totals[idx] ?? 0;
            const totalPct = maxTotal > 0 ? Math.max(4, (total / maxTotal) * 100) : 0;

            return (
              <div key={item.key} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-foreground font-medium">{item.label}</span>
                  <span className="text-muted tabular-nums">
                    {item.segments
                      .filter((s) => s.value > 0)
                      .map((s) => `${s.label}: ${s.value}`)
                      .join(" · ") || "0"}
                  </span>
                </div>

                <div className="bg-surface h-4 w-full overflow-hidden rounded-full">
                  <div
                    style={{ width: `${total > 0 ? totalPct : 0}%` }}
                    className="flex h-full overflow-hidden rounded-full"
                  >
                    {item.segments.map((seg) => {
                      if (seg.value <= 0 || total <= 0) return null;
                      const share = (seg.value / total) * 100;
                      return (
                        <div
                          key={seg.key}
                          style={{ width: `${share}%` }}
                          title={`${seg.label}: ${seg.value}`}
                          className={`h-full ${TONE_BG[seg.tone]}`}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

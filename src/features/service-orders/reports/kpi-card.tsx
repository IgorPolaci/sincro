import type { LucideIcon } from "lucide-react";

type KpiTone = "default" | "primary" | "emerald" | "amber" | "red" | "cyan";

type KpiCardProps = {
  label: string;
  value: string;
  helper?: string;
  tone?: KpiTone;
  icon?: LucideIcon;
};

const TONE_MAP: Record<KpiTone, { value: string; icon: string; border: string }> = {
  default: {
    value: "text-foreground",
    icon: "border-border bg-surface-elevated text-muted",
    border: "border-border",
  },
  primary: {
    value: "text-primary",
    icon: "border-primary/30 bg-primary/10 text-primary",
    border: "border-primary/30",
  },
  emerald: {
    value: "text-emerald-300",
    icon: "border-emerald-500/30 bg-emerald-500/10 text-emerald-400",
    border: "border-emerald-500/30",
  },
  amber: {
    value: "text-amber-300",
    icon: "border-amber-500/30 bg-amber-500/10 text-amber-400",
    border: "border-amber-500/30",
  },
  red: {
    value: "text-red-300",
    icon: "border-red-500/30 bg-red-500/10 text-red-400",
    border: "border-red-500/30",
  },
  cyan: {
    value: "text-cyan-300",
    icon: "border-cyan-500/30 bg-cyan-500/10 text-cyan-400",
    border: "border-cyan-500/30",
  },
};

export function KpiCard({
  label,
  value,
  helper,
  tone = "default",
  icon: Icon,
}: KpiCardProps) {
  const styles = TONE_MAP[tone];

  return (
    <article className={`bg-card rounded-2xl border p-4 shadow-sm sm:p-5 ${styles.border}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-muted text-xs font-semibold tracking-wide uppercase">{label}</p>
        {Icon && (
          <span
            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${styles.icon}`}
          >
            <Icon className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className={`mt-2 text-2xl font-black tracking-tight tabular-nums sm:text-3xl ${styles.value}`}>
        {value}
      </p>
      {helper && <p className="text-muted mt-1 text-xs">{helper}</p>}
    </article>
  );
}

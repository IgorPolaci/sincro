import Link from "next/link";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Minus,
} from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { fetchSla } from "@/features/service-orders/dashboard-queries";
import {
  formatDurationDH,
  type SlaSparklinePoint,
} from "@/features/service-orders/dashboard-utils";

type SlaCardsProps = {
  businessUnitId: string;
};

function OnTimeSparkline({ points }: { points: ReadonlyArray<SlaSparklinePoint> }) {
  const validPoints = points
    .map((point, index) => ({ ...point, index }))
    .filter((point): point is SlaSparklinePoint & { index: number; onTimePct: number } =>
      point.onTimePct !== null,
    );

  if (validPoints.length === 0) {
    return (
      <div className="border-border bg-surface text-muted flex h-10 items-center justify-center rounded-lg border border-dashed text-[11px]">
        Histórico de 6 meses aparecerá aqui
      </div>
    );
  }

  const coords = validPoints.map((pt) => {
    const x = points.length > 1 ? (pt.index / (points.length - 1)) * 100 : 50;
    const clamped = Math.max(0, Math.min(100, pt.onTimePct));
    const y = 14 + ((100 - clamped) / 100) * 72;
    return { ...pt, x, y };
  });

  const polylinePoints = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");

  return (
    <div className="space-y-1">
      <div className="px-2">
        <div className="relative h-9 w-full">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="h-full w-full overflow-visible text-emerald-400"
            role="img"
            aria-label="Evolução do percentual de entregas no prazo nos últimos 6 meses"
          >
            <line
              x1="0"
              y1="86"
              x2="100"
              y2="86"
              className="stroke-border"
              strokeWidth="1"
              strokeDasharray="2 3"
              vectorEffect="non-scaling-stroke"
            />
            {coords.length > 1 && (
              <polyline
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
                points={polylinePoints}
              />
            )}
          </svg>
          {coords.map((c) => (
            <span
              key={c.label}
              title={`${c.label}: ${Math.round(c.onTimePct)}%`}
              style={{ left: `${c.x}%`, top: `${c.y}%` }}
              className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-emerald-400 ring-2 ring-card"
            />
          ))}
        </div>
      </div>
      <div className="text-muted flex justify-between text-[10px] tabular-nums">
        {points.map((pt) => (
          <span key={pt.label}>{pt.label}</span>
        ))}
      </div>
    </div>
  );
}

export async function SlaCards({ businessUnitId }: SlaCardsProps) {
  const supabase = await createClient();
  const sla = await fetchSla(supabase, businessUnitId);

  const hasRepairAvg = sla.avgRepairHours !== null;
  const repairDelta = sla.repairHoursDelta;
  const repairDeltaFormatted =
    repairDelta !== null ? formatDurationDH(Math.abs(repairDelta)) : null;

  const hasOnTime = sla.onTimePct !== null;
  const onTimeRounded = hasOnTime ? Math.round(sla.onTimePct!) : null;
  const onTimeDelta =
    sla.onTimeDeltaPp !== null ? Math.round(sla.onTimeDeltaPp) : null;

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {/* Card 1: Tempo médio de conserto */}
      <article className="bg-card border-border flex h-full flex-col justify-between rounded-2xl border p-4 shadow-xl shadow-black/20">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-muted text-[11px] font-semibold tracking-wide uppercase">
              Tempo médio de conserto
            </p>
            <p className="text-foreground mt-1.5 text-3xl font-black tracking-tight tabular-nums">
              {formatDurationDH(sla.avgRepairHours)}
            </p>
          </div>
          <span className="border-border bg-surface-elevated text-cyan-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <Clock className="h-4 w-4" />
          </span>
        </div>

        <div className="mt-3 space-y-2.5">
          {repairDelta !== null && repairDeltaFormatted ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              {repairDelta < -0.5 ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ArrowDown className="h-3.5 w-3.5" />
                  {repairDeltaFormatted} mais rápido
                </span>
              ) : repairDelta > 0.5 ? (
                <span className="inline-flex items-center gap-1 text-red-400">
                  <ArrowUp className="h-3.5 w-3.5" />
                  {repairDeltaFormatted} mais lento
                </span>
              ) : (
                <span className="text-muted inline-flex items-center gap-1">
                  <Minus className="h-3.5 w-3.5" />
                  Estável vs mês anterior
                </span>
              )}
              <span className="text-muted font-normal">
                (ant.: {formatDurationDH(sla.prevAvgRepairHours)})
              </span>
            </div>
          ) : (
            <p className="text-muted text-xs">
              {hasRepairAvg
                ? `${sla.readyCountCurrent} ${sla.readyCountCurrent === 1 ? "O.S. concluída" : "O.S. concluídas"} no mês · sem histórico anterior.`
                : "Sem O.S. concluídas neste mês para calcular a média entrada → pronto."}
            </p>
          )}

          <div className="border-border bg-surface/60 grid grid-cols-2 gap-2 rounded-xl border p-2.5">
            <div>
              <p className="text-muted text-[10px] font-semibold uppercase">Concluídas no mês</p>
              <p className="text-foreground mt-0.5 text-sm font-bold tabular-nums">
                {sla.readyCountCurrent}
              </p>
            </div>
            <div>
              <p className="text-muted text-[10px] font-semibold uppercase">Mês anterior</p>
              <p className="text-foreground mt-0.5 text-sm font-bold tabular-nums">
                {formatDurationDH(sla.prevAvgRepairHours)}
              </p>
            </div>
          </div>
        </div>
      </article>

      {/* Card 2: % entregue no prazo */}
      <article className="bg-card border-border flex h-full flex-col justify-between rounded-2xl border p-4 shadow-xl shadow-black/20">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="text-muted text-[11px] font-semibold tracking-wide uppercase">
              Entregas no prazo
            </p>
            <p className="text-foreground mt-1.5 text-3xl font-black tracking-tight tabular-nums">
              {onTimeRounded !== null ? `${onTimeRounded}%` : "—"}
            </p>
          </div>
          <span className="border-border bg-surface-elevated text-emerald-400 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border">
            <CheckCircle2 className="h-4 w-4" />
          </span>
        </div>

        <div className="mt-3 space-y-2">
          {onTimeDelta !== null ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold">
              {onTimeDelta > 0 ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <ArrowUp className="h-3.5 w-3.5" />+{onTimeDelta} pp
                </span>
              ) : onTimeDelta < 0 ? (
                <span className="inline-flex items-center gap-1 text-red-400">
                  <ArrowDown className="h-3.5 w-3.5" />
                  {onTimeDelta} pp
                </span>
              ) : (
                <span className="text-muted inline-flex items-center gap-1">
                  <Minus className="h-3.5 w-3.5" />0 pp
                </span>
              )}
              <span className="text-muted font-normal">vs mês anterior</span>
            </div>
          ) : (
            <p className="text-muted text-xs">
              {hasOnTime
                ? `${sla.deliveredWithDeadlineCount} entregue(s) com prazo neste mês.`
                : "Nenhuma entrega com prazo informado neste mês."}
            </p>
          )}

          <OnTimeSparkline points={sla.sparkline} />

          {sla.deliveredWithoutDeadlineCount > 0 && (
            <div className="flex items-start gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                {sla.deliveredWithoutDeadlineCount} entregue(s) sem prazo.{" "}
                <Link
                  href="/ordens-de-servico/nova"
                  className="font-semibold underline hover:text-amber-200"
                >
                  Preencha o prazo na abertura da O.S.
                </Link>
              </span>
            </div>
          )}
        </div>
      </article>
    </div>
  );
}

export function SlaCardsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Carregando SLA" className="grid h-full gap-3 sm:grid-cols-2">
      {[1, 2].map((card) => (
        <div
          key={card}
          className="bg-card border-border space-y-3 rounded-2xl border p-3.5"
        >
          <div className="flex items-start justify-between">
            <div className="space-y-1.5">
              <div className="bg-surface-elevated h-3 w-32 animate-pulse rounded" />
              <div className="bg-surface-elevated h-7 w-20 animate-pulse rounded" />
            </div>
            <div className="bg-surface-elevated h-8 w-8 animate-pulse rounded-lg" />
          </div>
          <div className="bg-surface-elevated h-9 w-full animate-pulse rounded-lg" />
        </div>
      ))}
    </div>
  );
}

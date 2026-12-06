"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Maximize2, Minimize2, RefreshCw } from "lucide-react";
import { SP_TIMEZONE } from "@/features/service-orders/dashboard-utils";

const BURN_IN_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
  [2, 0],
  [0, 2],
  [-2, 0],
];

type TvShellProps = {
  headerLeft: React.ReactNode;
  headerCounters: React.ReactNode;
  children: React.ReactNode;
};

function formatClockSP(date: Date): { time: string; dateLabel: string } {
  const time = new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);

  const dateLabel = new Intl.DateTimeFormat("pt-BR", {
    timeZone: SP_TIMEZONE,
    weekday: "short",
    day: "2-digit",
    month: "short",
  }).format(date);

  return { time, dateLabel };
}

export function TvRefresher({
  headerLeft,
  headerCounters,
  children,
}: TvShellProps) {
  const router = useRouter();
  const [now, setNow] = useState<Date | null>(null);
  const [secondsSinceRefresh, setSecondsSinceRefresh] = useState(0);
  const [shiftIndex, setShiftIndex] = useState(0);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const scheduleControlsHide = () => {
      setControlsVisible(true);
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3000);
    };

    scheduleControlsHide();

    const toggleFullscreen = async () => {
      try {
        if (!document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        } else {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore fullscreen errors if blocked by browser
      }
    };

    const handleMouseMove = () => scheduleControlsHide();
    const handleFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
      scheduleControlsHide();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === "f" || e.key === "F") {
        e.preventDefault();
        void toggleFullscreen();
      }
    };

    window.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      window.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      setNow(new Date());
    }, 0);
    const secInterval = setInterval(() => {
      setNow(new Date());
      setSecondsSinceRefresh((prev) => prev + 1);
    }, 1000);

    const refreshInterval = setInterval(() => {
      router.refresh();
      setSecondsSinceRefresh(0);
      setShiftIndex((prev) => (prev + 1) % BURN_IN_OFFSETS.length);
    }, 60000);

    return () => {
      clearTimeout(initTimer);
      clearInterval(secInterval);
      clearInterval(refreshInterval);
    };
  }, [router]);

  const handleFullscreenClick = async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore fullscreen rejection
    }
  };

  const [dx, dy] = BURN_IN_OFFSETS[shiftIndex] ?? [0, 0];
  const clock = now ? formatClockSP(now) : { time: "--:--:--", dateLabel: "" };

  return (
    <div
      style={{ transform: `translate3d(${dx}px, ${dy}px, 0)` }}
      className="mx-auto flex min-h-screen w-full max-w-[1920px] flex-col gap-5 p-5 transition-transform duration-700 sm:p-7 2xl:p-10 motion-reduce:transform-none"
    >
      {/* Barra superior 16:9 */}
      <header className="border-border bg-card flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-5 py-4 shadow-xl shadow-black/30">
        {headerLeft}

        <div className="flex flex-wrap items-center gap-4">
          {headerCounters}

          <div className="border-border bg-surface-elevated rounded-xl border px-4 py-2 text-right">
            <p className="text-foreground text-2xl font-black tracking-tight tabular-nums 2xl:text-3xl">
              {clock.time}
            </p>
            {clock.dateLabel && (
              <p className="text-muted text-xs font-semibold capitalize">{clock.dateLabel}</p>
            )}
          </div>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-5">{children}</div>

      {/* Rodapé discreto + botão Tela cheia que some após 3s de inatividade */}
      <footer className="flex items-center justify-between gap-3 text-xs">
        <span className="text-muted inline-flex items-center gap-1.5 tabular-nums">
          <RefreshCw className="h-3.5 w-3.5" />
          atualizado há {secondsSinceRefresh}s
        </span>

        <div
          className={`flex items-center gap-2 transition-opacity duration-300 ${
            controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
          }`}
        >
          <Link
            href="/dashboard"
            className="border-border bg-card text-foreground hover:bg-surface-elevated inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Voltar ao painel
          </Link>

          <button
            type="button"
            onClick={handleFullscreenClick}
            title="Alternar tela cheia (atalho: F)"
            className="bg-primary hover:bg-primary-dark inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-white transition-colors"
          >
            {isFullscreen ? (
              <Minimize2 className="h-3.5 w-3.5" />
            ) : (
              <Maximize2 className="h-3.5 w-3.5" />
            )}
            <span>{isFullscreen ? "Sair da tela cheia (F)" : "Tela cheia (F)"}</span>
          </button>
        </div>
      </footer>
    </div>
  );
}

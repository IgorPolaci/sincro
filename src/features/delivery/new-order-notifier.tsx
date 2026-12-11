"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bell, BellOff } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

const preferenceKey = "sincro:new-order-sound";
const pollIntervalMs = 10_000;
const refreshDelayMs = 150;

export function NewOrderNotifier({ businessUnitId, autoRefresh }: { businessUnitId: string; autoRefresh: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(false);
  const audioContext = useRef<AudioContext | null>(null);
  const notifyNewOrder = useEffectEvent(() => {
    if (enabled) playNotification(audioContext);
  });

  useEffect(() => {
    const timeout = window.setTimeout(() => setEnabled(localStorage.getItem(preferenceKey) === "on"), 0);
    return () => window.clearTimeout(timeout);
  }, []);

  useEffect(() => {
    let active = true;
    let pollTimer: number | undefined;
    let refreshTimer: number | undefined;
    let removeChannel: (() => void) | undefined;

    function canRefresh() {
      return active && navigator.onLine && (!autoRefresh || document.visibilityState === "visible");
    }

    function schedulePoll() {
      window.clearTimeout(pollTimer);
      if (autoRefresh && canRefresh()) pollTimer = window.setTimeout(scheduleRefresh, pollIntervalMs);
    }

    function scheduleRefresh() {
      if (!canRefresh() || refreshTimer !== undefined) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = undefined;
        if (!canRefresh()) return;
        router.refresh();
        schedulePoll();
      }, refreshDelayMs);
    }

    function resumeRefresh() {
      if (canRefresh()) scheduleRefresh();
      else window.clearTimeout(pollTimer);
    }

    if (autoRefresh) {
      schedulePoll();
      document.addEventListener("visibilitychange", resumeRefresh);
      window.addEventListener("focus", resumeRefresh);
      window.addEventListener("online", resumeRefresh);
      window.addEventListener("offline", resumeRefresh);
    }

    try {
      const supabase = createClient();
      const filters = { schema: "public", table: "online_orders", filter: `business_unit_id=eq.${businessUnitId}` };
      const channel = supabase.channel(`new-orders:${businessUnitId}`);
      removeChannel = () => {
        void supabase.removeChannel(channel);
      };

      channel.on("postgres_changes", { ...filters, event: "INSERT" }, () => {
        if (!active) return;
        scheduleRefresh();
        notifyNewOrder();
      });
      if (autoRefresh) channel.on("postgres_changes", { ...filters, event: "UPDATE" }, scheduleRefresh);
      channel.subscribe((status) => {
        if (autoRefresh && status === "SUBSCRIBED") scheduleRefresh();
      });
    } catch {
      // The funnel can still refresh when the browser cannot open a WebSocket.
    }

    return () => {
      active = false;
      window.clearTimeout(pollTimer);
      window.clearTimeout(refreshTimer);
      if (autoRefresh) {
        document.removeEventListener("visibilitychange", resumeRefresh);
        window.removeEventListener("focus", resumeRefresh);
        window.removeEventListener("online", resumeRefresh);
        window.removeEventListener("offline", resumeRefresh);
      }
      removeChannel?.();
    };
  }, [autoRefresh, businessUnitId, router]);
  function toggle() {
    const next = !enabled;
    if (next) {
      const Context = window.AudioContext ?? window.webkitAudioContext;
      audioContext.current ??= new Context();
      void audioContext.current.resume();
      playNotification(audioContext);
    }
    setEnabled(next);
    localStorage.setItem(preferenceKey, next ? "on" : "off");
  }
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={enabled}
      className="inline-flex h-10 items-center gap-2 rounded-lg border bg-white px-4 text-sm font-semibold"
    >
      {enabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
      {enabled ? "Som ativado" : "Ativar som"}
    </button>
  );
}

function playNotification(contextRef: React.MutableRefObject<AudioContext | null>) {
  const Context = window.AudioContext ?? window.webkitAudioContext;
  const context = contextRef.current ?? new Context();
  contextRef.current = context;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(880, context.currentTime);
  oscillator.frequency.setValueAtTime(1175, context.currentTime + 0.12);
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.18, context.currentTime + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.32);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.34);
}

declare global {
  interface Window {
    webkitAudioContext: typeof AudioContext;
  }
}

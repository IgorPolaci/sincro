import { MhLogo } from "@/components/brand/mh-logo";

export default function DashboardLoading() {
  return (
    <div className="flex min-h-[55vh] flex-col items-center justify-center gap-3">
      <MhLogo variant="mark" size={64} className="animate-pulse motion-reduce:animate-none" priority />
      <p className="text-muted text-xs font-medium tracking-widest uppercase">Carregando…</p>
    </div>
  );
}

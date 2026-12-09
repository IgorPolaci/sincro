import { BackButton } from "@/components/shared/back-button";

export function PageHeader({
  title,
  description,
  action,
  showBack = true,
  backHref,
  preferBackHref = false,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  showBack?: boolean;
  backHref?: string;
  preferBackHref?: boolean;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        {showBack && (
          <BackButton fallbackHref={backHref} preferFallback={preferBackHref} iconOnly className="mt-0.5" />
        )}
        <div className="min-w-0">
          <h1 className="text-foreground text-2xl font-bold tracking-tight">{title}</h1>
          {description && <p className="text-muted mt-1 text-sm">{description}</p>}
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

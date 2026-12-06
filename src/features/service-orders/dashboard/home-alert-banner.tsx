import { createClient } from "@/lib/supabase/server";
import { fetchAlertSummary } from "@/features/service-orders/dashboard-queries";
import { AlertBanner } from "./alert-banner";

export async function HomeAlertBanner({
  businessUnitId,
}: {
  businessUnitId: string;
}) {
  const supabase = await createClient();
  const alerts = await fetchAlertSummary(supabase, businessUnitId);
  const topAlert = alerts.find(
    (alert) => alert.severity === "red" || alert.severity === "amber",
  );

  if (!topAlert) return null;
  return <AlertBanner alert={topAlert} />;
}

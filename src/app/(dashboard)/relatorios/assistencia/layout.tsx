import { Suspense } from "react";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { requireAccess } from "@/lib/access";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { getTodayDateStringSP } from "@/features/service-orders/dashboard-utils";
import { ReportFilters } from "@/features/service-orders/reports/report-filters";
import { ReportTabs } from "@/features/service-orders/reports/report-tabs";

export default async function AssistanceReportsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireAccess("report.view");

  const [supabase, { current }] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
  ]);

  if (current?.type !== "TECHNICAL_ASSISTANCE") {
    redirect("/dashboard");
  }

  const { data: profilesData } = await supabase
    .from("profiles")
    .select("id,name")
    .eq("active", true)
    .order("name");

  const technicians = (profilesData ?? []) as Array<{ id: string; name: string }>;
  const todaySP = getTodayDateStringSP();
  const monthStartSP = `${todaySP.slice(0, 7)}-01`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Relatórios da Assistência Técnica"
        description={`Indicadores operacionais e financeiros de ${current.name}.`}
      />

      <Suspense
        fallback={
          <div className="border-border bg-card h-12 animate-pulse rounded-xl border" />
        }
      >
        <ReportTabs />
      </Suspense>

      <Suspense
        fallback={
          <div className="border-border bg-card h-20 animate-pulse rounded-xl border" />
        }
      >
        <ReportFilters
          technicians={technicians}
          defaultFrom={monthStartSP}
          defaultTo={todaySP}
        />
      </Suspense>

      {children}
    </div>
  );
}

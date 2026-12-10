import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { renderPublicStorefront } from "@/features/delivery/render-public-store";
import { PublicTrackingLookup } from "@/features/service-orders/public-tracking-lookup";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";
import { createClient } from "@/lib/supabase/server";

export default async function HomePage() {
  const requestHeaders = await headers();
  const config = getDomainConfig();
  const host = resolveRequestHost(requestHeaders, undefined, config);
  const classification = classifyHost(host, config);

  if (classification.kind === "UNKNOWN" || classification.kind === "WWW_REDIRECT") {
    notFound();
  }

  if (classification.kind === "STORE") {
    if (!config.storeCatalogSlug) {
      notFound();
    }
    return renderPublicStorefront(config.storeCatalogSlug);
  }

  if (classification.kind === "MH_PUBLIC") {
    return <PublicTrackingLookup />;
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const [{ data: units }, { data: isAdmin }, cookieStore] = await Promise.all([
    supabase.from("business_units").select("id").eq("active", true).order("type"),
    supabase.rpc("is_org_admin"),
    cookies(),
  ]);

  if (isAdmin === true) {
    redirect("/selecionar-negocio");
  }

  const selectedUnitId = cookieStore.get("sincro_business_unit")?.value;
  if (units && units.length === 1 && selectedUnitId === units[0].id) {
    redirect("/dashboard");
  }

  redirect("/selecionar-negocio");
}

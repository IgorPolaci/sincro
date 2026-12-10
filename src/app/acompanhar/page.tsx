import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import { PublicTrackingLookup } from "@/features/service-orders/public-tracking-lookup";
import { MH_BRAND } from "@/lib/brand";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";

export const metadata: Metadata = {
  title: `Acompanhar Ordem de Serviço · ${MH_BRAND.name}`,
  description: "Consulte o status e as etapas da sua ordem de serviço na MH Informática e Celulares.",
};

export default async function PublicTrackingIndexPage() {
  const requestHeaders = await headers();
  const config = getDomainConfig();
  const host = resolveRequestHost(requestHeaders, undefined, config);
  const classification = classifyHost(host, config);
  if (classification.kind === "STORE" || classification.kind === "UNKNOWN") {
    notFound();
  }

  return <PublicTrackingLookup />;
}

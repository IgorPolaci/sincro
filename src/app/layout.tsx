import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Toaster } from "sonner";
import { BRAND_NAME } from "@/lib/brand";
import { classifyHost, getDomainConfig, resolveRequestHost } from "@/lib/domains";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const config = getDomainConfig();
  const host = resolveRequestHost(await headers(), undefined, config);
  const classification = classifyHost(host, config);
  const isConnectPood = classification.kind === "STORE" || classification.kind === "DELIVERY_APP";
  const brandName = isConnectPood ? "Connect Pood" : BRAND_NAME;
  const icon = isConnectPood ? "/brand/cp-mark.svg" : "/brand/favicon-32.png";
  return {
    title: { default: brandName, template: `%s | ${brandName}` },
    description: isConnectPood ? "Loja e Delivery" : "Gestão comercial, estoque e operações",
    icons: {
      icon: [{ url: icon, type: isConnectPood ? "image/svg+xml" : "image/png" }],
      apple: [{ url: icon }],
    },
  };
}

export const viewport: Viewport = {
  themeColor: "#0B0B0D",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="pt-BR"
      className="h-full antialiased"
    >
      <body className="min-h-full"><Toaster richColors position="top-right" />{children}</body>
    </html>
  );
}

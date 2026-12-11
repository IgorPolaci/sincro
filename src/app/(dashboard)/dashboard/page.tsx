import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Clock3,
  FileText,
  Package,
  ShieldAlert,
  ShoppingBag,
  Store,
  Truck,
  Tv,
  Users,
  Warehouse,
  Wrench,
  Zap,
} from "lucide-react";
import { MhLogo } from "@/components/brand/mh-logo";
import { DeliveryPanelHome } from "@/features/delivery/panel-home";
import { getActiveDeliveryOrderCount, getDeliveryStoreInfo } from "@/features/delivery/panel-data";
import { getLocalDateString } from "@/features/reports/calculate";
import { SlaCards, SlaCardsSkeleton } from "@/features/service-orders/dashboard/sla-cards";
import { createClient } from "@/lib/supabase/server";
import { getMyPermissions } from "@/lib/access";
import { MH_BRAND } from "@/lib/brand";
import { getBusinessUnitContext } from "@/lib/business-units";
import { getAdministrativeAppUrl, getPublicStoreUrl } from "@/lib/domains";
import {
  canAccessRoute,
  getFirstAllowedRoute,
  hasDashboardWidgetsAccess,
  hasPermissionRequirement,
} from "@/lib/route-access";
import { formatCurrency } from "@/lib/utils";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ acesso?: string }>;
}) {
  const [supabase, { current, hadRevokedSelection }, resolvedSearchParams] = await Promise.all([
    createClient(),
    getBusinessUnitContext(),
    searchParams,
  ]);
  if (!current) {
    redirect(hadRevokedSelection ? "/selecionar-negocio?motivo=unidade-revogada" : "/selecionar-negocio");
  }

  const grantedPermissions = await getMyPermissions(current.id);
  const accessDenied = resolvedSearchParams?.acesso === "negado";
  const hasWidgets = hasDashboardWidgetsAccess(current.type, grantedPermissions);
  if (!hasWidgets) {
    const firstAllowed = getFirstAllowedRoute(current.type, grantedPermissions);
    if (firstAllowed) {
      redirect(accessDenied ? `${firstAllowed}?acesso=negado` : firstAllowed);
    }
    return (
      <div className="mx-auto max-w-xl py-12">
        <div className="rounded-2xl border border-white/10 bg-[#161b22] p-8 text-center text-slate-200">
          <ShieldAlert className="mx-auto h-10 w-10 text-amber-400" />
          <h1 className="mt-4 text-xl font-bold text-white">Sem permissões nesta loja</h1>
          <p className="mt-2 text-sm text-slate-400">
            Seu usuário está vinculado a {current.name}, mas não possui módulos liberados nesta unidade no momento.
          </p>
          <Link
            href={getAdministrativeAppUrl("TECHNICAL_ASSISTANCE", "/selecionar-negocio")}
            className="mt-6 inline-flex items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
          >
            Voltar para seleção de negócios
          </Link>
        </div>
      </div>
    );
  }

  const unitId = current.id;
  const now = new Date();
  const deliveryMode = current.type === "STORE_DELIVERY";
  const today = deliveryMode ? getLocalDateString(now) : now.toISOString().slice(0, 10);
  const month = `${today.slice(0, 7)}-01`;
  const todayStart = `${today}T00:00:00-03:00`;
  const monthStart = `${month}T00:00:00-03:00`;
  const canViewRevenue = hasPermissionRequirement(grantedPermissions, ["finance.view", "report.view"]);
  const canViewServiceOrders = hasPermissionRequirement(grantedPermissions, "service_order.view");
  const canViewDeliveryOrders = hasPermissionRequirement(grantedPermissions, "delivery.view");
  const canViewMonitoring = canAccessRoute("/monitoramento", grantedPermissions, current.type);
  const canViewTvMode = canAccessRoute("/tv", grantedPermissions, current.type);

  const [
    profileIdResult,
    pendingServiceOrders,
    readyServiceOrders,
    activeOrders,
    deliveryToday,
    deliveryMonth,
    salesToday,
    salesMonth,
    osBilledMonth,
    store,
  ] = await Promise.all([
    supabase.rpc("current_profile_id"),
    !deliveryMode && canViewServiceOrders
      ? supabase
          .from("service_orders")
          .select("service_order_statuses!inner(code)", { count: "exact", head: true })
          .eq("business_unit_id", unitId)
          .not("service_order_statuses.code", "in", '("FECHADO","CANCELADO","ESTORNADO")')
      : Promise.resolve({ count: 0 }),
    !deliveryMode && canViewServiceOrders
      ? supabase
          .from("service_orders")
          .select("service_order_statuses!inner(code)", { count: "exact", head: true })
          .eq("business_unit_id", unitId)
          .eq("service_order_statuses.code", "AGUARDANDO_RETIRADA")
      : Promise.resolve({ count: 0 }),
    deliveryMode && canViewDeliveryOrders ? getActiveDeliveryOrderCount(unitId) : null,
    deliveryMode && canViewRevenue
      ? supabase
          .from("online_orders")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "DELIVERED")
          .gte("delivered_at", todayStart)
      : Promise.resolve({ data: [] }),
    deliveryMode && canViewRevenue
      ? supabase
          .from("online_orders")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "DELIVERED")
          .gte("delivered_at", monthStart)
      : Promise.resolve({ data: [] }),
    deliveryMode && canViewRevenue
      ? supabase
          .from("sales")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "COMPLETED")
          .gte("created_at", todayStart)
      : Promise.resolve({ data: [] }),
    deliveryMode && canViewRevenue
      ? supabase
          .from("sales")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "COMPLETED")
          .gte("created_at", monthStart)
      : Promise.resolve({ data: [] }),
    !deliveryMode && canViewRevenue
      ? supabase
          .from("service_orders")
          .select("total,service_order_statuses!inner(code)")
          .eq("business_unit_id", unitId)
          .in("service_order_statuses.code", ["FATURADO", "FECHADO"])
          .gte("created_at", month)
      : Promise.resolve({ data: [] }),
    deliveryMode ? getDeliveryStoreInfo() : null,
  ]);

  const { data: profile } = profileIdResult.data
    ? await supabase.from("profiles").select("name").eq("id", profileIdResult.data).maybeSingle()
    : { data: null };
  const sum = (rows: { total: number | string }[] | null) =>
    (rows ?? []).reduce((total, row) => total + Number(row.total), 0);
  const openCount = pendingServiceOrders.count ?? 0;
  const readyCount = readyServiceOrders.count ?? 0;
  const storeTodayTotal = sum(deliveryToday.data) + sum(salesToday.data);
  const storeMonthTotal = sum(deliveryMonth.data) + sum(salesMonth.data);

  const currentDate = new Intl.DateTimeFormat("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
    timeZone: "America/Sao_Paulo",
  }).format(now);
  const localHour = Number(
    new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).format(
      now,
    ),
  );
  const greeting = localHour < 12 ? "Bom dia" : localHour < 18 ? "Boa tarde" : "Boa noite";

  if (!deliveryMode) {
    const assistanceMetrics = [
      ...(canViewServiceOrders
        ? [
            {
              label: "O.S. em aberto",
              value: String(openCount),
              icon: Wrench,
              href: "/ordens-de-servico",
              pulse: openCount > 0,
              silverAccent: false,
            },
            {
              label: "Aguardando retirada",
              value: String(readyCount),
              icon: Clock3,
              href: "/ordens-de-servico?status=AGUARDANDO_RETIRADA",
              pulse: false,
              silverAccent: true,
            },
          ]
        : []),
      ...(canViewRevenue
        ? [
            {
              label: "Faturado no mês",
              value: formatCurrency(sum(osBilledMonth.data)),
              icon: Store,
              href: `/relatorios?from=${month}&to=${today}`,
              pulse: false,
              silverAccent: false,
            },
          ]
        : []),
    ];

    const assistanceShortcuts = (
      [
        ["Nova O.S.", "/ordens-de-servico/nova", Wrench, "Inicie um novo atendimento"],
        ["Novo recibo", "/recibos/novo", FileText, "Emitir recibo de venda"],
        ["Clientes", "/clientes", Users, "Base de clientes"],
        ["Produtos / Peças", "/produtos", Package, "Catálogo de peças e produtos"],
        ["Serviços e valores", "/configuracoes/servicos", Wrench, "Catálogo e preços de serviços"],
        ["Estoque", "/estoque", Warehouse, "Saldos e movimentações"],
        ["Relatórios", "/relatorios", BarChart3, "Métricas e análises"],
      ] as const
    ).filter(([, href]) => canAccessRoute(href, grantedPermissions, current.type));

    return (
      <div className="space-y-4 text-slate-100">
        {accessDenied && (
          <div
            role="alert"
            className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-200"
          >
            <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
            <span>Acesso negado. Você não tem permissão para acessar a página solicitada.</span>
          </div>
        )}

        <section className="bg-card relative overflow-hidden rounded-2xl border border-[#C3C5C9]/25 px-5 py-3.5 shadow-2xl shadow-black/40">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -right-24 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgb(211_34_42_/_0.32),transparent_68%)]"
          />
          <div className="relative flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="rounded-full border border-[#C3C5C9]/30 bg-white/5 px-2.5 py-0.5 font-medium text-[#C3C5C9] capitalize">
                  {currentDate}
                </span>
                <span className="border-primary/40 bg-primary/10 text-primary rounded-full border px-2.5 py-0.5 font-semibold">
                  {current?.name ?? MH_BRAND.name}
                </span>
                {MH_BRAND.whatsapp && (
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-slate-300">
                    WhatsApp: {MH_BRAND.whatsapp}
                  </span>
                )}
                {MH_BRAND.hours && (
                  <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-slate-300">
                    {MH_BRAND.hours}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                <h1 className="text-xl font-black tracking-tight text-white sm:text-2xl">
                  {greeting}, <span className="text-primary">{profile?.name?.split(" ")[0] ?? "bem-vindo"}</span>
                </h1>
                <p className="text-xs font-semibold text-[#C3C5C9]">{MH_BRAND.heroTitle}</p>
              </div>
              {MH_BRAND.heroSubtitle && <p className="text-muted mt-0.5 text-xs">{MH_BRAND.heroSubtitle}</p>}
            </div>

            <div className="relative flex flex-wrap items-center gap-2 lg:shrink-0">
              {canViewMonitoring && (
                <Link
                  href="/monitoramento"
                  className="border-primary/40 bg-primary/15 text-primary hover:bg-primary/25 inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
                >
                  <Activity className="h-3.5 w-3.5" />
                  Painel de monitoramento
                </Link>
              )}
              {canViewTvMode && (
                <Link
                  href="/tv"
                  className="border-border bg-surface-elevated/80 text-foreground hover:border-primary/50 hover:text-primary inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold transition-colors"
                >
                  <Tv className="h-3.5 w-3.5" />
                  Abrir modo TV
                </Link>
              )}
              <div className="hidden pl-2 lg:flex lg:items-center" aria-hidden="true">
                <MhLogo variant="mark" size={48} priority className="drop-shadow-[0_6px_16px_rgba(211,34,42,0.45)]" />
              </div>
            </div>
          </div>
        </section>

        <section className="grid gap-4 sm:grid-cols-3">
          {assistanceMetrics.map(({ label, value, icon: Icon, href, pulse, silverAccent }) => (
            <Link
              key={label}
              href={href}
              className="group bg-card mh-glow relative flex flex-col justify-between overflow-hidden rounded-2xl border px-4 py-3.5 shadow-xl shadow-black/20"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted truncate text-[11px] font-semibold tracking-wide uppercase">
                  {label}
                </span>
                <div className="mh-metal inline-flex shrink-0 rounded-lg p-2">
                  <Icon className="h-4 w-4" />
                </div>
              </div>
              <div className="mt-2.5 flex items-end justify-between gap-2">
                <p
                  className={`text-3xl font-black tracking-tight tabular-nums ${
                    silverAccent ? "text-[#C3C5C9]" : "text-white"
                  }`}
                >
                  {value}
                </p>
                <div className="flex items-center gap-2">
                  {pulse && (
                    <span className="text-primary inline-flex items-center gap-1 text-[11px] font-semibold">
                      <span className="bg-primary h-2 w-2 animate-pulse rounded-full motion-reduce:animate-none" />
                      Ativo
                    </span>
                  )}
                  <span className="text-muted group-hover:text-primary text-xs font-semibold transition-colors">
                    Ver →
                  </span>
                </div>
              </div>
              <span
                aria-hidden="true"
                className="bg-primary mh-bar-animate absolute right-0 bottom-0 left-0 h-0.5"
              />
            </Link>
          ))}
        </section>

        {canViewServiceOrders && current?.id && (
          <Suspense fallback={<SlaCardsSkeleton />}>
            <SlaCards businessUnitId={current.id} />
          </Suspense>
        )}

        {assistanceShortcuts.length > 0 && (
          <section>
            <div className="mb-2 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#C3C5C9] uppercase">
                <Zap className="text-primary h-3.5 w-3.5" />
                Acesso rápido
              </h2>
              <span className="text-muted text-[11px] tracking-widest uppercase">Assistência técnica</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {assistanceShortcuts.map(([label, href, Icon, description]) => (
                <Link
                  key={href}
                  href={href}
                  className="group bg-card mh-glow mh-bench-tile flex items-center gap-3 rounded-xl border border-[#2A2C31] px-3.5 py-3 hover:bg-[#1F2126]"
                >
                  <span className="mh-metal inline-flex shrink-0 rounded-lg p-2">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">{label}</span>
                    <span className="text-muted block truncate text-[11px]">{description}</span>
                  </span>
                  <ArrowRight className="group-hover:text-primary h-4 w-4 shrink-0 text-slate-600 transition group-hover:translate-x-1" />
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  const revenueHref = (from: string) =>
    canAccessRoute("/relatorios", grantedPermissions, current.type)
      ? `/relatorios?from=${from}&to=${today}`
      : canAccessRoute("/financeiro", grantedPermissions, current.type) ? "/financeiro" : undefined;
  const metrics = [
    ...(canViewDeliveryOrders ? [{
      label: "Pedidos em andamento",
      value: activeOrders === null ? "—" : String(activeOrders),
      icon: ShoppingBag,
      href: "/pedidos",
    }] : []),
    ...(canViewRevenue ? [
      {
        label: "Vendas hoje",
        value: deliveryToday.data && salesToday.data ? formatCurrency(storeTodayTotal) : "—",
        icon: Clock3,
        href: revenueHref(today),
      },
      {
        label: "Vendas no mês",
        value: deliveryMonth.data && salesMonth.data ? formatCurrency(storeMonthTotal) : "—",
        icon: Store,
        href: revenueHref(month),
      },
    ] : []),
  ];

  const shortcuts = ([
    ["Pedidos", "/pedidos", ShoppingBag, "Acompanhe o funil de vendas"],
    ["E-commerce", "/ecommerce", Store, "Gerencie sua loja online"],
    ["Produtos", "/produtos", Package, "Catálogo e preços"],
    ["Estoque", "/estoque", Warehouse, "Saldos e movimentações"],
    ["Relatórios", "/relatorios", BarChart3, "Métricas e análises"],
    ["Entrega e cupons", "/delivery/configuracoes", Truck, "Entrega, horários e cupons"],
  ] as const).filter(([, href]) => canAccessRoute(href, grantedPermissions, current.type));

  return (
    <DeliveryPanelHome
      firstName={profile?.name?.trim().split(/\s+/)[0]}
      greeting={greeting}
      currentDate={currentDate}
      status={store?.status}
      storefrontHref={store ? getPublicStoreUrl(store.slug) : undefined}
      newOrderHref={canAccessRoute("/vendas/nova", grantedPermissions, current.type) ? "/vendas/nova" : undefined}
      accessDenied={accessDenied}
      metrics={metrics}
      shortcuts={shortcuts}
    />
  );
}

import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  Activity,
  ArrowRight,
  BarChart3,
  Clock3,
  FileText,
  MessageCircleMore,
  Package,
  ShieldAlert,
  ShoppingBag,
  SlidersHorizontal,
  Store,
  Tv,
  Users,
  Warehouse,
  Wrench,
  Zap,
} from "lucide-react";
import { MhLogo } from "@/components/brand/mh-logo";
import { SlaCards, SlaCardsSkeleton } from "@/features/service-orders/dashboard/sla-cards";
import { createClient } from "@/lib/supabase/server";
import { getMyPermissions } from "@/lib/access";
import { MH_BRAND } from "@/lib/brand";
import { getBusinessUnitContext } from "@/lib/business-units";
import {
  canAccessRoute,
  getFirstAllowedRoute,
  hasDashboardWidgetsAccess,
  hasPermissionRequirement,
} from "@/lib/route-access";
import { formatCurrency, formatDate } from "@/lib/utils";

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
            href="/selecionar-negocio"
            className="mt-6 inline-flex items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white"
          >
            Voltar para seleção de negócios
          </Link>
        </div>
      </div>
    );
  }

  const unitId = current.id;
  const today = new Date().toISOString().slice(0, 10);
  const month = `${today.slice(0, 7)}-01`;
  const deliveryMode = current.type === "STORE_DELIVERY";
  const canViewRevenue = hasPermissionRequirement(grantedPermissions, ["finance.view", "report.view"]);
  const canViewAudit = hasPermissionRequirement(grantedPermissions, "audit.view");
  const canViewServiceOrders = hasPermissionRequirement(grantedPermissions, "service_order.view");
  const canViewDeliveryOrders = hasPermissionRequirement(grantedPermissions, "delivery.view");
  const canViewMonitoring = canAccessRoute("/monitoramento", grantedPermissions, current.type);
  const canViewTvMode = canAccessRoute("/tv", grantedPermissions, current.type);

  const [
    profileIdResult,
    activity,
    pendingServiceOrders,
    readyServiceOrders,
    activeOrders,
    deliveryToday,
    deliveryMonth,
    salesToday,
    salesMonth,
    osBilledMonth,
  ] = await Promise.all([
    supabase.rpc("current_profile_id"),
    deliveryMode && canViewAudit
      ? supabase
          .from("audit_logs")
          .select("id,action,entity,created_at,profiles(name)")
          .order("created_at", { ascending: false })
          .limit(6)
      : Promise.resolve({ data: [] }),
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
    deliveryMode && canViewDeliveryOrders
      ? supabase
          .from("online_orders")
          .select("*", { count: "exact", head: true })
          .eq("business_unit_id", unitId)
          .in("status", ["NEW", "CONFIRMED", "PREPARING", "READY", "OUT_FOR_DELIVERY"])
      : Promise.resolve({ count: 0 }),
    deliveryMode && canViewRevenue
      ? supabase
          .from("online_orders")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "DELIVERED")
          .gte("delivered_at", today)
      : Promise.resolve({ data: [] }),
    deliveryMode && canViewRevenue
      ? supabase
          .from("online_orders")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "DELIVERED")
          .gte("delivered_at", month)
      : Promise.resolve({ data: [] }),
    deliveryMode && canViewRevenue
      ? supabase
          .from("sales")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "COMPLETED")
          .gte("created_at", today)
      : Promise.resolve({ data: [] }),
    deliveryMode && canViewRevenue
      ? supabase
          .from("sales")
          .select("total")
          .eq("business_unit_id", unitId)
          .eq("status", "COMPLETED")
          .gte("created_at", month)
      : Promise.resolve({ data: [] }),
    !deliveryMode && canViewRevenue
      ? supabase
          .from("service_orders")
          .select("total,service_order_statuses!inner(code)")
          .eq("business_unit_id", unitId)
          .in("service_order_statuses.code", ["FATURADO", "FECHADO"])
          .gte("created_at", month)
      : Promise.resolve({ data: [] }),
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
  }).format(new Date());
  const localHour = Number(
    new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", hour12: false, timeZone: "America/Sao_Paulo" }).format(
      new Date(),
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

  const metrics = [
    ...(canViewDeliveryOrders
      ? [
          {
            label: "Pedidos em andamento",
            value: String(activeOrders.count ?? 0),
            icon: ShoppingBag,
            accent: "bg-amber-400/10 text-amber-400",
            href: "/pedidos",
          },
        ]
      : []),
    ...(canViewRevenue
      ? [
          {
            label: "Vendas hoje",
            value: formatCurrency(storeTodayTotal),
            icon: Clock3,
            accent: "bg-red-500/10 text-red-400",
            href: `/relatorios?from=${today}&to=${today}`,
          },
          {
            label: "Vendas no mês",
            value: formatCurrency(storeMonthTotal),
            icon: Store,
            accent: "bg-blue-500/10 text-blue-400",
            href: `/relatorios?from=${month}&to=${today}`,
          },
        ]
      : []),
  ];

  const shortcuts = (
    [
      ["Pedidos", "/pedidos", ShoppingBag, "Acompanhe o funil de vendas"],
      ["E-commerce", "/ecommerce", Store, "Gerencie sua loja online"],
      ["Produtos", "/produtos", Package, "Catálogo e preços"],
      ["Estoque", "/estoque", Warehouse, "Saldos e movimentações"],
      ["Relatórios", "/relatorios", BarChart3, "Métricas e análises"],
      ["Entrega e cupons", "/delivery/configuracoes", SlidersHorizontal, "Entrega, horários e cupons"],
    ] as const
  ).filter(([, href]) => canAccessRoute(href, grantedPermissions, current.type));

  return (
    <div className="text-slate-100">
      {accessDenied && (
        <div
          role="alert"
          className="mb-6 flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
          <span>Acesso negado. Você não tem permissão para acessar a página solicitada.</span>
        </div>
      )}
      <header className="mb-8 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div className="flex items-start gap-4">
          <span className="mt-1 grid h-11 w-11 shrink-0 place-items-center rounded-full border-2 border-[#ff3b30] text-[#ff3b30]">
            <MessageCircleMore className="h-6 w-6" />
          </span>
          <div>
            <h1 className="text-3xl font-black tracking-tight">
              {greeting}, <span className="text-[#ff3b30]">{profile?.name?.split(" ")[0] ?? "bem-vindo"}</span>
            </h1>
            <p className="mt-1 text-sm text-slate-500 capitalize">
              {currentDate} · {current?.name ?? "Selecione uma unidade operacional"}
            </p>
          </div>
        </div>
      </header>
      <section className="grid gap-4 lg:grid-cols-3">
        {metrics.map(({ label, value, icon: Icon, accent, href }) => (
          <Link
            key={label}
            href={href}
            className="group block rounded-2xl border border-[#252c3b] bg-[#0d111c]/95 p-5 shadow-xl shadow-black/10 transition hover:-translate-y-0.5 hover:border-[#ff3b30]/50"
          >
            <div className={`mb-3 inline-flex rounded-lg p-2 ${accent}`}>
              <Icon className="h-4 w-4" />
            </div>
            <p className="text-4xl font-black tracking-tight">{value}</p>
            <p className="mt-1 text-sm text-slate-500 group-hover:text-slate-300">{label} →</p>
          </Link>
        ))}
      </section>
      {shortcuts.length > 0 && (
        <section className="mt-8">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-bold tracking-wide text-slate-400 uppercase">
              <Zap className="h-4 w-4" />
              Acesso rápido
            </h2>
            <span className="text-xs tracking-widest text-slate-500 uppercase">Loja online</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {shortcuts.map(([label, href, Icon, description]) => (
              <Link
                key={href}
                href={href}
                className="group min-h-36 rounded-xl border border-[#252c3b] bg-[#090d16]/75 p-5 transition hover:-translate-y-0.5 hover:border-[#ff3b30]/50 hover:bg-[#111724]"
              >
                <span className="inline-flex rounded-lg bg-[#ff3b30]/10 p-2.5 text-[#ff3b30]">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="mt-4 flex items-center font-semibold">
                  {label}
                  <ArrowRight className="ml-auto h-4 w-4 text-slate-700 transition group-hover:translate-x-1 group-hover:text-[#ff3b30]" />
                </span>
                <span className="mt-1 block text-xs text-slate-500">{description}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {canViewAudit && (
        <section className="mt-8 overflow-hidden rounded-2xl border border-white/8 bg-[#161b22]">
          <div className="border-b border-white/8 px-5 py-4">
            <h2 className="font-semibold">Atividades recentes</h2>
          </div>
          <div className="divide-y divide-white/5">
            {activity.data?.length ? (
              activity.data.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-4 px-5 py-4 text-sm">
                  <div>
                    <span className="font-medium">
                      {(item.profiles as unknown as { name: string } | null)?.name ?? "Sistema"}
                    </span>{" "}
                    <span className="text-slate-400">
                      {item.action.toLowerCase()} em {item.entity}
                    </span>
                  </div>
                  <time className="text-xs text-slate-500">{formatDate(item.created_at)}</time>
                </div>
              ))
            ) : (
              <p className="px-5 py-10 text-center text-sm text-slate-500">As ações auditadas aparecerão aqui.</p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

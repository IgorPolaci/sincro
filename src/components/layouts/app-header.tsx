"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  BarChart3,
  Bell,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  FileText,
  Headphones,
  Home,
  LogOut,
  Menu,
  Package,
  Repeat2,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Store,
  Tv,
  Users,
  Warehouse,
  Wrench,
  X,
} from "lucide-react";
import { logout } from "@/features/auth/actions";
import { BrandLogo } from "@/components/brand/brand-logo";
import { MH_BRAND, type BrandIdentity } from "@/lib/brand";
import { getAdministrativeAppUrl } from "@/lib/domains";
import type { BusinessUnit } from "@/lib/business-units";
import type { Permission } from "@/lib/permission-catalog";
import {
  ADMIN_USERS_HREF,
  ASSISTANCE_MENU,
  DELIVERY_MENU,
  canAccessRoute,
  filterMenuGroups,
  type MenuGroupDef,
  type MenuIconName,
} from "@/lib/route-access";
import { cn } from "@/lib/utils";
import {
  countCriticalAlerts,
  type DashboardAlert,
} from "@/features/service-orders/dashboard-utils";

const ICONS: Record<MenuIconName, typeof Home> = {
  Headphones,
  Wrench,
  Activity,
  ClipboardList,
  Users,
  Warehouse,
  Package,
  ShoppingCart,
  BarChart3,
  ShieldCheck,
  Store,
  Settings,
  FileText,
};

export function AppHeader({
  name,
  organization,
  currentUnit,
  brand = {
    name: MH_BRAND.name,
    tagline: MH_BRAND.tagline,
    logo: MH_BRAND.mark,
    mark: MH_BRAND.mark,
    fallback: "MH",
  },
  selectionHref = getAdministrativeAppUrl("TECHNICAL_ASSISTANCE", "/selecionar-negocio"),
  permissions,
  canSwitchUnit = true,
  canReturnToSelection,
  isOrgAdmin = false,
  alerts = [],
}: {
  name: string;
  organization: string;
  currentUnit: BusinessUnit | null;
  brand?: BrandIdentity;
  selectionHref?: string;
  permissions: readonly Permission[];
  canSwitchUnit?: boolean;
  canReturnToSelection?: boolean;
  isOrgAdmin?: boolean;
  alerts?: ReadonlyArray<DashboardAlert>;
}) {
  const path = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const lastAlertRefreshRef = useRef(0);
  const isDelivery = currentUnit?.type === "STORE_DELIVERY";
  const rawGroups = isDelivery ? DELIVERY_MENU : ASSISTANCE_MENU;
  const groups = filterMenuGroups(rawGroups, permissions);
  const showAdminUsers = Boolean(isOrgAdmin && canAccessRoute(ADMIN_USERS_HREF, permissions));
  const showSelectionLink = canReturnToSelection ?? (canSwitchUnit || Boolean(isOrgAdmin));
  const showAlerts = !isDelivery && canAccessRoute("/ordens-de-servico", permissions, currentUnit?.type);
  const showTvMode = !isDelivery && canAccessRoute("/tv", permissions, currentUnit?.type);
  const criticalCount = countCriticalAlerts(alerts);
  const badgeLabel = criticalCount > 9 ? "9+" : String(criticalCount);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (!headerRef.current?.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpenMenu(null);
        setMobileOpen(false);
      }
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // ALERT_REFRESH: atualiza alertas ao retornar à aba (máx 1x/min) apenas na Assistência
  useEffect(() => {
    if (!showAlerts) return;
    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      const nowMs = Date.now();
      if (nowMs - lastAlertRefreshRef.current < 60000) return;
      lastAlertRefreshRef.current = nowMs;
      if (typeof (router as { refresh?: () => void })?.refresh === "function") {
        (router as { refresh: () => void }).refresh();
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [router, showAlerts]);

  const closeMenu = () => setOpenMenu(null);
  const toggleMenu = (key: string) => setOpenMenu((current) => (current === key ? null : key));
  const profileMenuOpen = openMenu === "__profile__";
  const alertsMenuOpen = openMenu === "__alerts__";

  return (
    <header ref={headerRef} className="app-topbar print:hidden">
      <div className={cn("flex items-center gap-2 px-4 lg:px-5", isDelivery ? "h-[54px]" : "h-14")}>
        <Link
          href="/dashboard"
          onClick={closeMenu}
          className="mr-2 flex shrink-0 items-center gap-2.5 font-black tracking-tight text-white"
        >
          <BrandLogo brand={brand} size={36} />
          <span className="hidden text-sm font-bold tracking-tight whitespace-nowrap sm:inline">{brand.name}</span>
        </Link>
        <nav className="hidden h-full items-center gap-1 lg:flex" aria-label="Navegação principal">
          <TopLink href="/dashboard" label="Início" icon={Home} active={path === "/dashboard"} onSelect={closeMenu} />
          {groups.map((group) => (
            <NavDropdown
              key={group.label}
              group={group}
              path={path}
              open={openMenu === group.label}
              onToggle={() => toggleMenu(group.label)}
              onClose={closeMenu}
            />
          ))}
        </nav>
        <div className="ml-auto hidden h-full items-center gap-2 lg:flex">
          {showAlerts && (
            <div className="relative h-full">
              <button
                type="button"
                aria-label="Alertas da assistência"
                aria-expanded={alertsMenuOpen}
                aria-haspopup="menu"
                onClick={() => toggleMenu("__alerts__")}
                className="relative flex h-full cursor-pointer items-center justify-center rounded-lg px-2 text-slate-300 hover:bg-white/5 hover:text-white"
              >
                <Bell className="h-4 w-4" />
                {criticalCount > 0 && (
                  <span className="bg-primary absolute top-2.5 right-0.5 inline-flex min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-4 font-bold text-white tabular-nums">
                    {badgeLabel}
                  </span>
                )}
              </button>
              {alertsMenuOpen && (
                <div className="app-dropdown right-0 w-80" role="menu">
                  <div className="border-b border-white/8 px-3 py-2.5">
                    <p className="text-xs font-bold tracking-wide text-white uppercase">
                      Alertas da bancada
                    </p>
                  </div>
                  {alerts.length === 0 ? (
                    <div className="flex items-center gap-2 px-3 py-4 text-xs text-slate-400">
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span>Tudo em dia</span>
                    </div>
                  ) : (
                    <div className="max-h-80 overflow-y-auto py-1">
                      {alerts.map((alert) => (
                        <Link
                          key={alert.id}
                          href={alert.href}
                          onClick={closeMenu}
                          className="app-dropdown-item"
                          role="menuitem"
                        >
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              alert.severity === "red"
                                ? "bg-red-400"
                                : alert.severity === "amber"
                                  ? "bg-amber-400"
                                  : "bg-cyan-400"
                            }`}
                          />
                          <span className="text-xs font-medium text-slate-200">{alert.text}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="relative h-full">
            <button
              type="button"
              aria-expanded={profileMenuOpen}
              aria-haspopup="menu"
              onClick={() => toggleMenu("__profile__")}
              className="flex h-full cursor-pointer items-center gap-2 rounded-lg px-2 text-left hover:bg-white/5"
            >
              <span
                className={cn(
                  "relative grid h-8 w-8 place-items-center rounded-full text-sm font-bold text-white",
                  isDelivery ? "bg-[#ff3b30]" : "bg-primary",
                )}
              >
                {name.slice(0, 1).toUpperCase()}
                <span className="absolute right-0 bottom-0 h-2 w-2 rounded-full bg-emerald-400 ring-2 ring-[#090d17]" />
              </span>
              <span>
                <span className="block max-w-32 truncate text-xs font-semibold text-white">{name}</span>
                <span className="block max-w-32 truncate text-[10px] text-slate-500">
                  {currentUnit?.name ?? organization}
                </span>
              </span>
              <ChevronDown className={cn("h-3.5 w-3.5 text-slate-500 transition", profileMenuOpen && "rotate-180")} />
            </button>
            {profileMenuOpen && (
              <div className="app-dropdown right-0 w-64" role="menu">
                <div className="border-b border-white/8 p-3">
                  <p className="truncate text-sm font-semibold text-white">{isDelivery ? brand.name : organization}</p>
                  <p className="mt-1 truncate text-xs text-slate-500">
                    {currentUnit?.type === "STORE_DELIVERY" ? "Loja e Delivery" : "Assistência Técnica"}
                  </p>
                </div>
                {showTvMode && (
                  <Link href="/tv" onClick={closeMenu} className="app-dropdown-item" role="menuitem">
                    <Tv />
                    Abrir modo TV
                  </Link>
                )}
                {showAdminUsers && (
                  <Link href={ADMIN_USERS_HREF} onClick={closeMenu} className="app-dropdown-item" role="menuitem">
                    <Users />
                    Usuários e permissões
                  </Link>
                )}
                {showSelectionLink && (
                  <Link href={selectionHref} onClick={closeMenu} className="app-dropdown-item" role="menuitem">
                    <Repeat2 />
                    {canSwitchUnit ? "Trocar negócio" : "Voltar à seleção"}
                  </Link>
                )}
                <form action={logout}>
                  <button type="submit" className="app-dropdown-item w-full cursor-pointer text-red-300" role="menuitem">
                    <LogOut />
                    Sair
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((value) => !value)}
          className="ml-auto rounded-lg p-2 text-slate-300 hover:bg-white/5 lg:hidden"
          aria-label={mobileOpen ? "Fechar menu" : "Abrir menu"}
        >
          {mobileOpen ? <X /> : <Menu />}
        </button>
      </div>
      {!isDelivery && <div className="mh-divider" />}
      {mobileOpen && (
        <nav className="max-h-[calc(100vh-54px)] overflow-y-auto border-t border-white/8 bg-[#090d17] p-3 lg:hidden">
          <MobileLink href="/dashboard" label="Início" icon={Home} close={() => setMobileOpen(false)} />
          {groups.map((group) => (
            <div key={group.label} className="mt-4">
              <p className="px-3 pb-2 text-[10px] font-bold tracking-[.18em] text-slate-600 uppercase">{group.label}</p>
              {group.items.map((item) => (
                <MobileLink
                  key={item.href}
                  href={item.href}
                  label={item.label}
                  icon={ICONS[item.icon]}
                  close={() => setMobileOpen(false)}
                />
              ))}
            </div>
          ))}
          <div className="mt-4 border-t border-white/8 pt-3">
            {showAlerts && (
              <div className="mb-3 rounded-xl border border-white/8 bg-white/[0.02] p-2">
                <p className="px-2 pb-1 text-[10px] font-bold tracking-[.18em] text-slate-500 uppercase">
                  Alertas {criticalCount > 0 ? `(${badgeLabel})` : ""}
                </p>
                {alerts.length === 0 ? (
                  <p className="flex items-center gap-2 px-2 py-1.5 text-xs text-slate-400">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    Tudo em dia
                  </p>
                ) : (
                  alerts.map((alert) => (
                    <Link
                      key={alert.id}
                      href={alert.href}
                      onClick={() => setMobileOpen(false)}
                      className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs text-slate-200 hover:bg-white/5"
                    >
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          alert.severity === "red"
                            ? "bg-red-400"
                            : alert.severity === "amber"
                              ? "bg-amber-400"
                              : "bg-cyan-400"
                        }`}
                      />
                      <span>{alert.text}</span>
                    </Link>
                  ))
                )}
              </div>
            )}
            {showTvMode && (
              <MobileLink
                href="/tv"
                label="Abrir modo TV"
                icon={Tv}
                close={() => setMobileOpen(false)}
              />
            )}
            {showAdminUsers && (
              <MobileLink
                href={ADMIN_USERS_HREF}
                label="Usuários e permissões"
                icon={Users}
                close={() => setMobileOpen(false)}
              />
            )}
            {showSelectionLink && (
              <MobileLink
                href={selectionHref}
                label={canSwitchUnit ? "Trocar negócio" : "Voltar à seleção"}
                icon={Repeat2}
                close={() => setMobileOpen(false)}
              />
            )}
            <form action={logout}>
              <button type="submit" className="app-mobile-link w-full cursor-pointer text-red-300">
                <LogOut />
                Sair
              </button>
            </form>
          </div>
        </nav>
      )}
    </header>
  );
}

function TopLink({
  href,
  label,
  icon: Icon,
  active,
  onSelect,
}: {
  href: string;
  label: string;
  icon: typeof Home;
  active: boolean;
  onSelect: () => void;
}) {
  return (
    <Link href={href} onClick={onSelect} className={cn("app-toplink", active && "app-toplink-active")}>
      <Icon />
      {label}
    </Link>
  );
}

function NavDropdown({
  group,
  path,
  open,
  onToggle,
  onClose,
}: {
  group: MenuGroupDef;
  path: string;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
}) {
  const active = group.items.some((item) => path === item.href || path.startsWith(`${item.href}/`));
  const Icon = ICONS[group.icon];
  return (
    <div className="relative h-full">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={onToggle}
        className={cn("app-toplink h-full cursor-pointer", active && "app-toplink-active")}
      >
        <Icon />
        {group.label}
        <ChevronDown className={cn("h-3 w-3 transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="app-dropdown left-0 w-72" role="menu">
          {group.items.map((item) => {
            const ItemIcon = ICONS[item.icon];
            return (
              <Link key={item.href} href={item.href} onClick={onClose} className="app-dropdown-item" role="menuitem">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-white/5 text-slate-400">
                  <ItemIcon />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-slate-200">{item.label}</span>
                  {item.description && <span className="block text-[11px] text-slate-500">{item.description}</span>}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MobileLink({
  href,
  label,
  icon: Icon,
  close,
}: {
  href: string;
  label: string;
  icon: typeof Home;
  close: () => void;
}) {
  return (
    <Link href={href} onClick={close} className="app-mobile-link">
      <Icon />
      {label}
    </Link>
  );
}

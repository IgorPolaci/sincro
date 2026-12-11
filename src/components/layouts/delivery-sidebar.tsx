"use client";

import {
  BarChart3, ChevronDown, Home, LogOut, Menu, Repeat2, Settings,
  ShoppingBag, Store, Truck, Warehouse, X,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BrandLogo } from "@/components/brand/brand-logo";
import { logout } from "@/features/auth/actions";
import type { BrandIdentity } from "@/lib/brand";
import type { Permission } from "@/lib/permission-catalog";
import { ADMIN_USERS_HREF, canAccessRoute } from "@/lib/route-access";

const groups = [
  { label: "Pedidos", icon: ShoppingBag, items: [
    ["/pedidos", "Funil de pedidos"], ["/pedidos?visualizacao=historico", "Histórico de pedidos"],
    ["/vendas", "Venda no balcão"], ["/vendas/nova", "Nova venda (PDV)"], ["/clientes", "Clientes"],
  ] },
  { label: "Loja online", icon: Store, items: [
    ["/ecommerce", "E-commerce"], ["/ecommerce/produtos", "Catálogo online"],
    ["/ecommerce/produtos/novo", "Cadastrar produto online"],
  ] },
  { label: "Estoque", icon: Warehouse, items: [
    ["/estoque", "Saldo de estoque"],
  ] },
  { label: "Relatórios", icon: BarChart3, href: "/relatorios" },
  { label: "Entrega e cupons", icon: Truck, href: "/delivery/configuracoes" },
  { label: "Gestão", icon: Settings, items: [
    ["/auditoria", "Auditoria"],
    ["/configuracoes/importacao", "Importação"], ["/configuracoes/lixeira", "Lixeira"], ["/configuracoes/backups", "Backups"],
  ] },
] as const;

const desktopMedia = "(min-width: 1024px)";
function subscribeToViewport(update: () => void) {
  const media = window.matchMedia(desktopMedia);
  media.addEventListener("change", update);
  return () => media.removeEventListener("change", update);
}

type DeliverySidebarProps = {
  brand: BrandIdentity;
  name: string;
  avatarUrl?: string | null;
  role: string;
  permissions: readonly Permission[];
  orderCount: number | null;
  selectionHref: string | null;
  canManageOrgUsers: boolean;
};

export function DeliverySidebar({
  brand, name, avatarUrl, role, permissions, orderCount, selectionHref, canManageOrgUsers,
}: DeliverySidebarProps) {
  const path = usePathname();
  const search = useSearchParams();
  const desktop = useSyncExternalStore(subscribeToViewport, () => window.matchMedia(desktopMedia).matches, () => true);
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [openedGroups, setOpenedGroups] = useState<string[]>([]);
  const canAccess = (href: string) => canAccessRoute(href, permissions, "STORE_DELIVERY");
  const initials = name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("");

  useEffect(() => {
    dialog.current?.close();
  }, [path, search]);

  function hrefInBranch(href: string) {
    const base = href.split("?")[0];
    return path === base || path.startsWith(`${base}/`);
  }

  const contents = (
    <>
      <div className="delivery-brand">
        {!desktop && (
          <button type="button" className="delivery-drawer-close" aria-label="Fechar menu" onClick={() => dialog.current?.close()}>
            <X aria-hidden="true" />
          </button>
        )}
        <Link
          href="/dashboard"
          aria-label={`Início do painel ${brand.name}`}
          className="delivery-brand-home"
          onNavigate={() => dialog.current?.close()}
        >
          <BrandLogo brand={brand} size={186} className="delivery-brand-logo" />
        </Link>
        <p className="delivery-brand-name">{brand.name}</p>
        <p className="delivery-brand-caption">Loja e Delivery</p>
      </div>
      <nav className="delivery-navigation" aria-label="Navegação Connect Pood">
        <Link href="/dashboard" aria-current={path === "/dashboard" ? "page" : undefined} className="delivery-nav-row" onNavigate={() => dialog.current?.close()}>
          <Home aria-hidden="true" /> Início
        </Link>
        {groups.map((group) => {
          const Icon = group.icon;
          if ("href" in group) {
            if (!canAccess(group.href)) return null;
            return (
              <Link key={group.label} href={group.href} aria-current={hrefInBranch(group.href) ? "page" : undefined} className="delivery-nav-row" onNavigate={() => dialog.current?.close()}>
                <Icon aria-hidden="true" /> {group.label}
              </Link>
            );
          }
          const items: [string, string][] = group.items.filter(([href]) => canAccess(href)).map(([href, label]) => [href, label]);
          if (group.label === "Gestão" && canManageOrgUsers) items.push([ADMIN_USERS_HREF, "Usuários e permissões"]);
          if (!items.length) return null;

          const activeItems = items.filter(([href]) => hrefInBranch(href));
          const history = path === "/pedidos" && search.get("visualizacao") === "historico";
          const activeHref = history
            ? activeItems.find(([href]) => href.includes("?"))?.[0]
            : activeItems.filter(([href]) => !href.includes("?")).sort(([a], [b]) => b.length - a.length)[0]?.[0];
          const expanded = !!activeHref || openedGroups.includes(group.label);

          return (
            <div key={group.label}>
              <button
                type="button"
                className="delivery-nav-row"
                data-active={!!activeHref}
                aria-expanded={expanded}
                aria-disabled={!!activeHref}
                onClick={() => {
                  if (activeHref) return;
                  setOpenedGroups((open) => open.includes(group.label)
                    ? open.filter((label) => label !== group.label)
                    : [...open, group.label]);
                }}
              >
                <Icon aria-hidden="true" /> <span className="grow text-left">{group.label}</span>
                {group.label === "Pedidos" && orderCount !== null && <span className="delivery-order-badge" aria-label={`${orderCount} pedidos em andamento`}>{orderCount}</span>}
                <ChevronDown className="delivery-nav-chevron" aria-hidden="true" />
              </button>
              {expanded && (
                <ul className="delivery-subnav">
                  {items.map(([href, label]) => (
                    <li key={href}>
                      <Link href={href} aria-current={activeHref === href ? "page" : undefined} onNavigate={() => dialog.current?.close()}>{label}</Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </nav>
      <footer className="delivery-account">
        <div className="delivery-account-name">
          <span className="delivery-avatar" aria-hidden="true">
            {avatarUrl ? <Image src={avatarUrl} alt="" width={40} height={40} unoptimized /> : initials}
          </span>
          <div className="min-w-0">
            <p className="truncate font-semibold" title={name}>{name}</p>
            <p className="truncate text-sm text-muted">{role}</p>
          </div>
        </div>
        <div className="delivery-account-actions">
          {selectionHref && (
            <Link href={selectionHref} className="delivery-secondary-button" onNavigate={() => dialog.current?.close()}>
              <Repeat2 aria-hidden="true" /> Trocar negócio
            </Link>
          )}
          <form action={logout}>
            <button type="submit" className="delivery-secondary-button" aria-label="Sair" title="Sair">
              <LogOut aria-hidden="true" />{!selectionHref && <span>Sair</span>}
            </button>
          </form>
        </div>
      </footer>
    </>
  );

  return (
    <>
      <header className="delivery-mobile-header print:hidden">
        <button
          ref={trigger}
          type="button"
          className="delivery-secondary-button"
          aria-label="Abrir menu"
          aria-haspopup="dialog"
          aria-controls="delivery-navigation-drawer"
          onClick={() => dialog.current?.showModal()}
        >
          <Menu aria-hidden="true" />
        </button>
        <BrandLogo brand={brand} size={32} />
        <span>{brand.name}</span>
      </header>
      {desktop ? (
        <aside className="delivery-sidebar print:hidden">{contents}</aside>
      ) : (
        <dialog
          id="delivery-navigation-drawer"
          className="delivery-sidebar delivery-drawer print:hidden"
          ref={dialog}
          aria-label="Menu Connect Pood"
          onClose={() => trigger.current?.focus()}
          onClick={({ currentTarget, target, clientX, clientY }) => {
            if (target !== currentTarget) return;
            const { top, right, bottom, left } = currentTarget.getBoundingClientRect();
            if (clientX < left || clientX > right || clientY < top || clientY > bottom) currentTarget.close();
          }}
        >
          {contents}
        </dialog>
      )}
    </>
  );
}

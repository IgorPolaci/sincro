import Link from "next/link";
import { ArrowRight, ArrowUpRight, Plus, ShieldAlert, Zap, type LucideIcon } from "lucide-react";

type Metric = { label: string; value: string; icon: LucideIcon; href?: string };
type Shortcut = readonly [label: string, href: string, icon: LucideIcon, description: string];

type DeliveryPanelHomeProps = {
  firstName: string | undefined;
  greeting: string;
  currentDate: string;
  status?: { is_open: boolean; message: string } | null;
  storefrontHref?: string;
  newOrderHref?: string;
  accessDenied: boolean;
  metrics: Metric[];
  shortcuts: readonly Shortcut[];
};

export function DeliveryPanelHome({
  firstName, greeting, currentDate, status, storefrontHref, newOrderHref, accessDenied, metrics, shortcuts,
}: DeliveryPanelHomeProps) {
  return (
    <div className="delivery-home">
      {accessDenied && (
        <p role="alert" className="delivery-denied">
          <ShieldAlert aria-hidden="true" /> Acesso negado. Você não tem permissão para acessar a página solicitada.
        </p>
      )}
      <header className="delivery-hero">
        <div className="delivery-hero-copy">
          <h1>{greeting}{firstName && <>, <span>{firstName}</span></>}</h1>
          <p>{currentDate} · Loja e Delivery</p>
          {status && (
            <span className="delivery-operation" title={status.message}>
              Plataforma · {status.is_open ? "Operação online ativa" : status.message}
            </span>
          )}
        </div>
        {(newOrderHref || storefrontHref) && (
          <div className="delivery-hero-actions">
            {newOrderHref && (
              <Link href={newOrderHref} className="delivery-primary-button" title="Registrar uma venda no PDV">
                Novo pedido <Plus aria-hidden="true" />
              </Link>
            )}
            {storefrontHref && (
              <a href={storefrontHref} target="_blank" rel="noopener noreferrer" className="delivery-secondary-button">
                Loja online <ArrowUpRight aria-hidden="true" />
              </a>
            )}
          </div>
        )}
      </header>

      {metrics.length > 0 && (
        <section className="delivery-metrics" aria-label="Indicadores da loja">
          {metrics.map(({ label, value, icon: Icon, href }) => {
            const card = (
              <>
                <span className="delivery-icon-tile"><Icon aria-hidden="true" /></span>
                <span className="delivery-metric-value">{value}</span>
                <span className="delivery-metric-label">{label} {href && <ArrowRight aria-hidden="true" />}</span>
              </>
            );
            return href
              ? <Link key={label} href={href} className="delivery-panel-card delivery-metric">{card}</Link>
              : <div key={label} className="delivery-panel-card delivery-metric">{card}</div>;
          })}
        </section>
      )}

      {shortcuts.length > 0 && (
        <section aria-labelledby="delivery-shortcuts-title" className="min-w-0">
          <h2 id="delivery-shortcuts-title" className="delivery-shortcuts-heading"><Zap aria-hidden="true" /> Acesso rápido</h2>
          <div className="delivery-shortcuts">
            {shortcuts.map(([label, href, Icon, description]) => (
              <Link key={href} href={href} className="delivery-panel-card delivery-shortcut">
                <span className="delivery-icon-tile"><Icon aria-hidden="true" /></span>
                <span className="delivery-shortcut-label">{label} <ArrowRight aria-hidden="true" /></span>
                <span className="delivery-shortcut-description">{description}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

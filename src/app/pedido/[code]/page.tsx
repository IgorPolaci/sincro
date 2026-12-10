import { notFound } from "next/navigation";
import { BackButton } from "@/components/shared/back-button";
import { resolveBoundStoreForRequest } from "@/lib/public-store";
import { createClient } from "@/lib/supabase/server";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/utils";

type PublicOrderItem = {
  id: string;
  product_name: string;
  sku?: string;
  variation_attribute?: string | null;
  variation_value?: string | null;
  quantity: number | string;
  unit_price: number | string;
  total: number | string;
  options?: Array<{ group_name: string; option_name: string; price_delta: number | string }>;
};

type PublicOrder = {
  number: string;
  code: string;
  store_slug?: string | null;
  customer_name: string;
  status: string;
  fulfillment: string;
  subtotal?: number | string;
  discount?: number | string;
  delivery_fee?: number | string;
  total: number | string;
  created_at: string;
  updated_at: string;
  items?: PublicOrderItem[];
};

const labels: Record<string, string> = {
  NEW: "Recebido",
  CONFIRMED: "Confirmado",
  PREPARING: "Em preparação",
  READY: "Pronto",
  OUT_FOR_DELIVERY: "Saiu para entrega",
  DELIVERED: "Entregue",
  CANCELLED: "Cancelado",
};

export default async function TrackOrderPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const cleanCode = code?.trim();
  if (!cleanCode || cleanCode.length > 40) notFound();

  const context = await resolveBoundStoreForRequest();
  if (context.surface === "MH_PUBLIC" || context.surface === "UNKNOWN") {
    notFound();
  }
  if (context.isStoreDomain && !context.boundSlug) {
    notFound();
  }

  const supabase = await createClient();
  const { data } = await supabase.rpc("get_public_order", { p_code: cleanCode });
  if (!data) notFound();
  const order = data as PublicOrder;

  if (context.isStoreDomain) {
    const orderSlug = order.store_slug?.trim().toLowerCase();
    if (!orderSlug || orderSlug !== context.boundSlug) {
      notFound();
    }
    if (context.organizationId || context.businessUnitId) {
      const { data: bindingOk, error: bindingError } = await supabase.rpc("verify_public_store_binding", {
        p_slug: orderSlug,
        p_organization_id: context.organizationId ?? undefined,
        p_business_unit_id: context.businessUnitId ?? undefined,
      });
      if (bindingError || bindingOk !== true) {
        notFound();
      }
    }
  }

  const fallbackHref = context.isStoreDomain
    ? "/"
    : order.store_slug
      ? `/loja/${order.store_slug}`
      : "/";

  return (
    <main className="mx-auto flex min-h-screen max-w-xl items-center p-5">
      <div className="w-full rounded-2xl border bg-white p-8 shadow-sm">
        <BackButton fallbackHref={fallbackHref} tone="light" className="mb-5" />
        <p className="text-muted text-sm">Pedido #{order.number}</p>
        <h1 className="mt-2 text-2xl font-bold">Olá, {order.customer_name}</h1>

        <div className="mt-6 rounded-xl bg-slate-50 p-5">
          <Badge tone={order.status === "CANCELLED" ? "danger" : order.status === "DELIVERED" ? "success" : "warning"}>
            {labels[order.status] ?? order.status}
          </Badge>
          <p className="text-muted mt-3 text-sm">Última atualização em {formatDate(order.updated_at)}</p>
        </div>

        {order.items && order.items.length > 0 && (
          <div className="mt-6 space-y-3 border-t pt-5 text-sm">
            <h2 className="font-semibold text-slate-900">Itens do pedido</h2>
            <ul className="divide-y">
              {order.items.map((item) => (
                <li key={item.id} className="py-3">
                  <div className="flex justify-between gap-3">
                    <span className="font-medium text-slate-900">
                      {Number(item.quantity)}× {item.product_name}
                    </span>
                    <strong className="shrink-0">{formatCurrency(item.total)}</strong>
                  </div>
                  {item.variation_value && (
                    <p className="mt-1 text-xs font-medium text-slate-700">
                      {item.variation_attribute ? `${item.variation_attribute}: ` : "Variação: "}
                      {item.variation_value}
                      {item.sku ? ` · SKU ${item.sku}` : ""}
                    </p>
                  )}
                  {item.options && item.options.length > 0 && (
                    <p className="text-muted mt-0.5 text-xs">
                      Complementos:{" "}
                      {item.options
                        .map(
                          (op) =>
                            `${op.group_name}: ${op.option_name}${
                              Number(op.price_delta) !== 0 ? ` (${formatCurrency(op.price_delta)})` : ""
                            }`,
                        )
                        .join(" · ")}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-6 space-y-1.5 border-t pt-5 text-sm">
          {order.subtotal !== undefined && (
            <div className="text-muted flex justify-between">
              <span>Subtotal</span>
              <span>{formatCurrency(order.subtotal)}</span>
            </div>
          )}
          {Number(order.delivery_fee ?? 0) > 0 && (
            <div className="text-muted flex justify-between">
              <span>Entrega</span>
              <span>{formatCurrency(order.delivery_fee ?? 0)}</span>
            </div>
          )}
          {Number(order.discount ?? 0) > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Desconto</span>
              <span>- {formatCurrency(order.discount ?? 0)}</span>
            </div>
          )}
          <div className="flex justify-between pt-2 text-base font-bold">
            <span>Total</span>
            <strong>{formatCurrency(order.total)}</strong>
          </div>
        </div>
      </div>
    </main>
  );
}

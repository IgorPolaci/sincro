import { z } from "zod";
import { BrandLogo } from "@/components/brand/brand-logo";
import type { BrandIdentity } from "@/lib/brand";
import type { Tables } from "@/lib/supabase/database.types";
import { formatCurrency } from "@/lib/utils";
import styles from "./order-receipt.module.css";

type OrderItem = Pick<Tables<"online_order_items">,
  "id" | "product_name" | "variation_attribute" | "variation_value" | "quantity" | "total"
> & {
  online_order_item_options: Pick<Tables<"online_order_item_options">, "id" | "group_name" | "option_name">[];
};

export type PrintableOrder = Pick<Tables<"online_orders">,
  "id" | "number" | "created_at" | "fulfillment" | "customer_name" | "delivery_address" | "notes"
  | "status" | "payment_method" | "cash_change_for" | "subtotal" | "discount" | "delivery_fee" | "total"
> & { online_order_items: OrderItem[] };

const addressSchema = z.object({
  street: z.string().trim().optional(),
  number: z.string().trim().optional(),
  complement: z.string().trim().optional(),
  neighborhood: z.string().trim().optional(),
});

const fulfillmentLabels = { DELIVERY: "Entrega", PICKUP: "Retirar no local", LOCAL: "Consumo no local" };
const paymentLabels: Record<PrintableOrder["payment_method"], string> = {
  CASH: "Dinheiro", PIX: "Pix", CREDIT_CARD: "Cartão de crédito", DEBIT_CARD: "Cartão de débito",
  BANK_TRANSFER: "Transferência", BOLETO: "Boleto", OTHER: "Outro",
};

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo",
});

export function OrderReceipt({ order, brand, width }: {
  order: PrintableOrder; brand: BrandIdentity; width: 58 | 80;
}) {
  const address = order.fulfillment === "DELIVERY" ? addressSchema.safeParse(order.delivery_address).data : undefined;
  const street = [address?.street, address?.number].filter(Boolean).join(", ");
  const location = [street, address?.neighborhood, address?.complement].filter(Boolean).join(" · ");
  // Closing an online order records its receivable as paid in the system.
  const paymentStatus = order.status === "DELIVERED" ? "Pago no sistema"
    : order.status === "CANCELLED" ? "Pedido cancelado"
    : "Aguardando confirmação";
  return (
    <article id="online-order-receipt" className={styles.receipt} data-paper={width} aria-label="Recibo do pedido">
      <header className={styles.receiptHeader}>
        <BrandLogo brand={brand} size={100} className={styles.logo} />
        <p>{brand.name}</p>
        <h1>Pedido Nº {order.number}</h1>
        <time dateTime={order.created_at}>{dateTime.format(new Date(order.created_at))}</time>
        <p className={styles.internalCode}>Cód. interno: {order.id}</p>
      </header>

      <section className={styles.section} aria-label="Entrega ou retirada">
        <h2>{fulfillmentLabels[order.fulfillment]}</h2>
        {order.status === "CANCELLED" && <p><strong>PEDIDO CANCELADO</strong></p>}
        <p>{order.customer_name}</p>
        {location && <p>{location}</p>}
        {order.notes && <p>Observações: {order.notes}</p>}
      </section>

      <section className={styles.section}>
        <h2>Itens do pedido</h2>
        <ul className={styles.items}>
          {order.online_order_items.map((item) => (
            <li key={item.id}>
              <strong>{item.product_name}</strong>
              {item.variation_value && <p>{item.variation_attribute ? `${item.variation_attribute}: ` : ""}{item.variation_value}</p>}
              {item.online_order_item_options.map((option) => (
                <p key={option.id}>+ {option.group_name}: {option.option_name}</p>
              ))}
              <span className={styles.amountRow}><span>Qtd.: {item.quantity}</span><span>{formatCurrency(item.total)}</span></span>
            </li>
          ))}
        </ul>
      </section>

      <dl className={styles.section}>
        <div className={styles.amountRow}><dt>Subtotal</dt><dd>{formatCurrency(order.subtotal)}</dd></div>
        {order.discount > 0 && <div className={styles.amountRow}><dt>Desconto</dt><dd>− {formatCurrency(order.discount)}</dd></div>}
        {order.delivery_fee > 0 && <div className={styles.amountRow}><dt>Entrega</dt><dd>{formatCurrency(order.delivery_fee)}</dd></div>}
        <div className={`${styles.amountRow} ${styles.total}`}><dt>Total</dt><dd>{formatCurrency(order.total)}</dd></div>
      </dl>

      <section className={styles.section}>
        <h2>Forma de pagamento</h2>
        <p className={styles.amountRow}><span>{paymentLabels[order.payment_method]}</span><span>{formatCurrency(order.total)}</span></p>
        <p>{paymentStatus}</p>
        {order.payment_method === "CASH" && order.cash_change_for !== null && (
          <p>Troco para {formatCurrency(order.cash_change_for)}</p>
        )}
      </section>
      <footer className={styles.footer}>Recibo de pedido · Sincro<br />Não é documento fiscal</footer>
    </article>
  );
}

import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { getBrandForUnit } from "@/lib/brand";
import { OrderReceipt, type PrintableOrder } from "./order-receipt";

afterEach(cleanup);

const order: PrintableOrder = {
  id: "2d0e29ab-af5a-4a0a-a490-adc34af30453",
  number: "207",
  created_at: "2026-10-20T21:28:00Z",
  status: "NEW",
  customer_name: "Cliente de teste",
  fulfillment: "PICKUP",
  delivery_address: null,
  notes: null,
  payment_method: "CASH",
  cash_change_for: 100,
  subtotal: 89.9,
  delivery_fee: 0,
  discount: 0,
  total: 89.9,
  online_order_items: [{
    id: "produto-1",
    product_name: "Produto de teste",
    variation_attribute: "Sabor",
    variation_value: "Morango",
    quantity: 1,
    total: 89.9,
    online_order_item_options: [{ id: "op-1", group_name: "Complementos", option_name: "Extra" }],
  }],
};
const brand = getBrandForUnit("STORE_DELIVERY", "/brand/cp-mark.svg");

describe("recibo de pedido online", () => {
  it("mostra a logo, itens e total, com pagamento ainda não confirmado para um pedido novo", () => {
    render(<OrderReceipt order={order} brand={brand} width={58} />);
    expect(screen.getByRole("article")).toHaveAttribute("data-paper", "58");
    expect(screen.getByRole("img", { name: "Connect Pood" })).toHaveAttribute("src", brand.logo);
    expect(screen.getByRole("heading", { name: "Pedido Nº 207" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Retirar no local" })).toBeInTheDocument();
    expect(screen.getByText("Sabor: Morango")).toBeInTheDocument();
    expect(screen.getByText("+ Complementos: Extra")).toBeInTheDocument();
    expect(screen.getByText(/Troco para.*100,00/)).toBeInTheDocument();
    expect(screen.getByText("Aguardando confirmação")).toBeInTheDocument();
    expect(screen.queryByText("Pago no sistema")).not.toBeInTheDocument();
  });

  it("usa os valores já gravados para entrega, desconto e total do pedido concluído", () => {
    render(<OrderReceipt order={{
      ...order,
      fulfillment: "DELIVERY",
      delivery_address: { street: "Rua Exemplo", number: "50", neighborhood: "Centro" },
      status: "DELIVERED",
      payment_method: "PIX",
      delivery_fee: 6,
      discount: 5,
      total: 90.9,
    }} brand={brand} width={80} />);
    expect(screen.getByText("Rua Exemplo, 50 · Centro")).toBeInTheDocument();
    const totals = screen.getByText("Subtotal").closest("dl")!;
    expect(within(totals).getByText(/90,90/)).toBeInTheDocument();
    expect(within(totals).getByText(/6,00/)).toBeInTheDocument();
    expect(within(totals).getByText(/−.*5,00/)).toBeInTheDocument();
    expect(screen.getByText("Pago no sistema")).toBeInTheDocument();
    expect(screen.queryByText(/Troco para/)).not.toBeInTheDocument();
  });
});

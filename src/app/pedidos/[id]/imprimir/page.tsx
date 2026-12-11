import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { OrderPrintButton } from "@/features/delivery/order-print-button";
import { OrderReceipt, type PrintableOrder } from "@/features/delivery/order-receipt";
import { requireAccess } from "@/lib/access";
import { requireProfile } from "@/lib/auth";
import { getBusinessUnitContext } from "@/lib/business-units";
import { createClient } from "@/lib/supabase/server";
import { getUnitBrand } from "@/lib/unit-brand";
import styles from "@/features/delivery/order-receipt.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Imprimir pedido" };

const widthSchema = z.enum(["58", "80"]).catch("80");

export default async function PrintOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ largura?: string | string[] }>;
}) {
  const id = z.uuid().safeParse((await params).id);
  if (!id.success) notFound();
  const profile = await requireProfile();
  if (profile.must_change_password) redirect("/alterar-senha");
  await requireAccess("delivery.view", { unitType: "STORE_DELIVERY" });

  const [{ current }, supabase, query] = await Promise.all([
    getBusinessUnitContext(), createClient(), searchParams,
  ]);
  if (current?.type !== "STORE_DELIVERY") notFound();

  const [{ data, error }, brand] = await Promise.all([
    supabase.from("online_orders")
      .select("id,number,created_at,fulfillment,customer_name,delivery_address,notes,status,payment_method,cash_change_for,subtotal,discount,delivery_fee,total,online_order_items(id,product_name,variation_attribute,variation_value,quantity,total,online_order_item_options(id,group_name,option_name))")
      .eq("id", id.data)
      .eq("organization_id", profile.organization_id)
      .eq("business_unit_id", current.id)
      .maybeSingle(),
    getUnitBrand(current),
  ]);
  if (error || !data) notFound();
  const order: PrintableOrder = data;
  const width = widthSchema.parse(query.largura) === "58" ? 58 : 80;

  return (
    <main className={styles.preview}>
      <div className={styles.toolbar}>
        <Link href="/pedidos">Voltar aos pedidos</Link>
        <nav aria-label="Largura do papel">
          {([58, 80] as const).map((size) => (
            <Link key={size} href={`?largura=${size}`} aria-current={size === width ? "page" : undefined}>
              {size} mm
            </Link>
          ))}
        </nav>
        <OrderPrintButton orderId={order.id} width={width} />
      </div>
      <OrderReceipt order={order} brand={brand} width={width} />
    </main>
  );
}

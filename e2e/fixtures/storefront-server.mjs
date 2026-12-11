import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

mkdirSync(".next", { recursive: true });
writeFileSync(".next/storefront-fixture-tsconfig.json", JSON.stringify({ extends: "../tsconfig.json" }));

const migration = readFileSync(
  new URL("../../supabase/migrations/202610200001_sneaker_demo_store.sql", import.meta.url),
  "utf8",
);
const seededProducts = JSON.parse(migration.split("$products$")[1]);
const slug = "sincro-sneakers";
const id = (value) => `00000000-0000-4000-8000-${String(value).padStart(12, "0")}`;
const categories = [...new Set(seededProducts.map((product) => product.category))].map((name, index) => ({
  name,
  id: id(index + 100),
}));
const products = seededProducts.map((product, index) => ({
  id: id(index + 1),
  listing_id: id(index + 50),
  name: product.name,
  slug: product.slug,
  description: product.short,
  category_id: categories.find((category) => category.name === product.category).id,
  price: product.promo ?? product.price,
  regular_price: product.price,
  promotional: Boolean(product.promo),
  featured: product.featured,
  available: product.stock,
  has_variations: true,
  variation_attribute_name: "Numeração",
  max_per_order: 3,
  variations: product.sizes.slice(0, 3).map((size, sizeIndex) => ({
    id: id(500 + index * 10 + sizeIndex),
    product_id: id(800 + index * 10 + sizeIndex),
    sku: `${product.sku}-${size}`,
    attribute_value: String(size),
    price: product.promo ?? product.price,
    active: true,
    available: sizeIndex ? 4 : 2,
  })),
  images: [
    {
      path: `/demo/sneakers/${{ Corrida: "running", Casual: "casual", Infantil: "kids", "Treino e Academia": "training" }[product.category] ?? "trail"}.png`,
      primary: true,
    },
  ],
  option_groups:
    index === 0
      ? [
          {
            id: id(200),
            name: "Embalagem",
            minimum: 1,
            maximum: 1,
            options: [
              { id: id(201), name: "Presente", price_delta: 5 },
              { id: id(202), name: "Padrão", price_delta: 0 },
            ],
          },
        ]
      : [],
}));

let open = true;
let surcharge = 0;
let orders = [];
let attempts = [];
const money = (value) => Math.round(value * 100) / 100;

function makeQuote(input) {
  const items = input.p_items.map((line) => {
    const product = products.find((item) => item.id === line.product_id);
    const variation = product.variations.find((item) => item.id === line.variation_id);
    const unitPrice = money(variation.price + (line.option_ids.includes(id(201)) ? 5 : 0) + surcharge);
    return { ...line, name: product.name, unit_price: unitPrice, total: money(line.quantity * unitPrice) };
  });
  const subtotal = money(items.reduce((sum, line) => sum + line.total, 0));
  const deliveryFee = input.p_fulfillment === "DELIVERY" && input.p_delivery_zone_id === id(301) ? 12 : 0;
  const validCoupon = input.p_coupon_code === "PASSO10";
  const discount = validCoupon ? 10 : 0;
  return {
    subtotal,
    items,
    delivery_fee: deliveryFee,
    discount,
    total: money(subtotal + deliveryFee - discount),
    coupon: { code: input.p_coupon_code, valid: validCoupon, discount, message: null },
    issues: [],
  };
}

createServer(async (request, response) => {
  const send = (data, status = 200) =>
    response.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));
  try {
    const url = new URL(request.url, "http://localhost");
    if (url.pathname === "/health") return send({ ready: true });
    if (url.pathname === "/observed") return send({ orders, attempts });
    if (url.pathname === "/scenario" && request.method === "POST") {
      if (url.searchParams.has("reset")) {
        orders = [];
        attempts = [];
        surcharge = 0;
        open = true;
      }
      if (url.searchParams.has("surcharge")) surcharge = Number(url.searchParams.get("surcharge"));
      if (url.searchParams.has("closed")) open = false;
      return send({ ready: true });
    }
    if (!url.pathname.startsWith("/rest/v1/rpc/")) return send({}, 404);

    let body = "";
    for await (const chunk of request) body += chunk;
    const input = JSON.parse(body || "{}");
    const rpc = url.pathname.split("/").at(-1);
    if (rpc === "consume_rate_limit") return send([{ allowed: true, retry_after: 0 }]);
    if (input.p_slug !== slug) return send({}, 404);

    switch (rpc) {
      case "get_public_catalog":
        return send({
          store: {
            name: "Connect Pood",
            slug,
            description: "Tênis para acompanhar seu ritmo.",
            is_open: open,
            minimum_order: 99,
            delivery_enabled: true,
            pickup_enabled: true,
            local_enabled: false,
            whatsapp: null,
            opening_hours: "Seg a sáb, das 9h às 19h",
            accent_color: "#9a3412",
            logo_path: "/brand/cp-mark.svg",
            banner_path: "/demo/sneakers/hero.png",
          },
          categories,
          products,
          zones: [{ id: id(301), name: "Centro", neighborhood: "Centro", fee: 12, minimum_order: 99 }],
        });
      case "get_public_store_status":
        return send(
          open
            ? { is_open: true, message: "Aberto", closes_at: "19:00" }
            : { is_open: false, message: "Fechado", next_opening: "Amanhã às 09:00" },
        );
      case "get_public_store_suggestions":
        return send([]);
      case "record_checkout_attempt":
        attempts.push(input);
        return send(null);
      case "quote_public_order":
        return send(makeQuote(input));
      case "create_public_order": {
        orders.push(input);
        const quote = makeQuote(input);
        if (!open || input.p_expected_total !== quote.total) return send({ message: "Cotação desatualizada" }, 400);
        await new Promise((resolve) => setTimeout(resolve, 350));
        return send({ number: "T001", public_code: "test123456789012", total: quote.total });
      }
      default:
        return send({}, 404);
    }
  } catch (error) {
    console.error(error);
    send({ message: "Erro na fixture" }, 500);
  }
}).listen(55432, "127.0.0.1");

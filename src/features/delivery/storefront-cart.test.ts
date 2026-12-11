import { describe, expect, it } from "vitest";
import { addItemToStorefrontCart, type StorefrontCartItem, type StorefrontProduct } from "./storefront-cart";
import type { CatalogVariation } from "@/lib/variations";

const sucoProduct: StorefrontProduct = {
  id: "prod-suco",
  listing_id: "list-suco",
  name: "Suco 500 ml",
  slug: "suco-500-ml",
  description: "Suco natural",
  category_id: null,
  price: 10,
  regular_price: 10,
  promotional: false,
  available: 6,
  has_variations: true,
  variation_attribute_name: "Sabor",
  max_per_order: null,
  featured: false,
  images: [],
  option_groups: [
    {
      id: "grp-emb",
      name: "Embalagem",
      minimum: 0,
      maximum: 1,
      options: [
        { id: "opt-copo", name: "Copo reciclável", price_delta: 0 },
        { id: "opt-garrafa", name: "Garrafa térmica", price_delta: 2.5 },
      ],
    },
  ],
};

const laranja: CatalogVariation = {
  id: "var-lar",
  product_id: "sku-lar",
  sku: "SUCO-LAR",
  attribute_value: "Laranja",
  price: 10,
  available: 4,
  active: true,
};

const uva: CatalogVariation = {
  id: "var-uva",
  product_id: "sku-uva",
  sku: "SUCO-UVA",
  attribute_value: "Uva",
  price: 12,
  available: 2,
  active: true,
};

describe("storefront cart separation for variations and complements", () => {
  it("keeps distinct lines for distinct variations and distinct complements on same variation", () => {
    let cart: StorefrontCartItem[] = [];
    cart = addItemToStorefrontCart(cart, sucoProduct, ["opt-copo"], laranja);
    cart = addItemToStorefrontCart(cart, sucoProduct, ["opt-garrafa"], laranja);
    cart = addItemToStorefrontCart(cart, sucoProduct, [], uva);

    expect(cart).toHaveLength(3);
    expect(cart[0].variationValue).toBe("Laranja");
    expect(cart[0].variationAttribute).toBe("Sabor");
    expect(cart[0].optionSummary).toBe("Embalagem: Copo reciclável");
    expect(cart[0].unitPrice).toBe(10);

    expect(cart[1].variationValue).toBe("Laranja");
    expect(cart[1].optionSummary).toBe("Embalagem: Garrafa térmica");
    expect(cart[1].unitPrice).toBe(12.5);

    expect(cart[2].variationValue).toBe("Uva");
    expect(cart[2].optionSummary).toBe("");
    expect(cart[2].unitPrice).toBe(12);
  });

  it("caps line quantity at variation available stock", () => {
    let cart: StorefrontCartItem[] = [];
    cart = addItemToStorefrontCart(cart, sucoProduct, [], uva);
    cart = addItemToStorefrontCart(cart, sucoProduct, [], uva);
    cart = addItemToStorefrontCart(cart, sucoProduct, [], uva);

    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(2);
  });

  it("shares stock across complements and the order limit across variations", () => {
    const product = { ...sucoProduct, max_per_order: 5 };
    let cart = addItemToStorefrontCart([], product, ["opt-copo"], laranja, 3);
    cart = addItemToStorefrontCart(cart, product, ["opt-garrafa"], laranja, 2);
    cart = addItemToStorefrontCart(cart, product, [], uva, 2);

    expect(cart.map(({ quantity }) => quantity)).toEqual([3, 1, 1]);
    expect(addItemToStorefrontCart(cart, product, [], uva)).toBe(cart);
  });
});

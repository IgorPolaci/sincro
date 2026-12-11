import type { CatalogVariation } from "@/lib/variations";

export type StorefrontProductOption = { id: string; name: string; price_delta: number | string };
export type StorefrontOptionGroup = {
  id: string;
  name: string;
  minimum: number;
  maximum: number;
  options: StorefrontProductOption[];
};

export type StorefrontProduct = {
  id: string;
  listing_id: string;
  name: string;
  slug: string;
  description: string | null;
  category_id: string | null;
  price: number | string;
  min_price?: number | string;
  max_price?: number | string;
  has_price_range?: boolean;
  regular_price: number | string;
  promotional: boolean;
  available: number | string;
  available_variations_count?: number;
  has_variations?: boolean;
  variation_attribute_name?: string | null;
  variations?: CatalogVariation[];
  max_per_order?: number | string | null;
  featured: boolean;
  available_for_delivery?: boolean;
  available_for_pickup?: boolean;
  delivery?: boolean;
  pickup?: boolean;
  images: { path: string; alt: string | null; primary: boolean }[];
  option_groups: StorefrontOptionGroup[];
};

export type StorefrontCartItem = StorefrontProduct & {
  cartId: string;
  variationId: string | null;
  variationAttribute: string | null;
  variationValue: string | null;
  sku?: string;
  maxQty: number;
  quantity: number;
  optionIds: string[];
  optionSummary: string;
  unitPrice: number;
};

export function buildStorefrontCartId(productId: string, variationId: string | null, optionIds: string[]): string {
  return `${productId}::${variationId ?? "simple"}::${[...optionIds].sort().join(",")}`;
}

export function getStorefrontCartCapacity(
  cart: StorefrontCartItem[],
  product: StorefrontProduct,
  variationId: string | null,
  available: number | string,
) {
  let productQuantity = 0;
  let skuQuantity = 0;
  for (const item of cart) {
    if (item.id !== product.id) continue;
    productQuantity += item.quantity;
    if (item.variationId === variationId) skuQuantity += item.quantity;
  }

  const orderLimit = product.max_per_order == null ? Infinity : Number(product.max_per_order);
  return Math.max(0, Math.floor(Math.min(999, orderLimit - productQuantity, Number(available) - skuQuantity)));
}

export function getStorefrontLineCapacity(cart: StorefrontCartItem[], item: StorefrontCartItem) {
  const available = item.variationId
    ? (item.variations?.find((variation) => variation.id === item.variationId)?.available ?? item.maxQty)
    : item.available;
  return Math.min(999 - item.quantity, getStorefrontCartCapacity(cart, item, item.variationId, available));
}

export function addItemToStorefrontCart(
  current: StorefrontCartItem[],
  product: StorefrontProduct,
  optionIds: string[],
  variation: CatalogVariation | null,
  quantity = 1,
): StorefrontCartItem[] {
  if (product.has_variations && (!variation || !variation.active)) return current;
  const variationId = variation?.id ?? null;
  const available = variation?.available ?? product.available;
  const cartId = buildStorefrontCartId(product.id, variationId, optionIds);
  const existing = current.find((item) => item.cartId === cartId);
  const quantityToAdd = Math.min(
    Math.floor(quantity),
    getStorefrontCartCapacity(current, product, variationId, available),
    999 - (existing?.quantity ?? 0),
  );
  if (!Number.isFinite(quantityToAdd) || quantityToAdd < 1) return current;

  const selected = product.option_groups.flatMap((group) =>
    group.options.filter((option) => optionIds.includes(option.id)).map((option) => ({ ...option, group: group.name })),
  );
  const basePrice = variation ? Number(variation.price) : Number(product.price);
  const unitPrice = basePrice + selected.reduce((sum, option) => sum + Number(option.price_delta), 0);
  const optionSummary = selected.map((option) => `${option.group}: ${option.name}`).join(" · ");
  const maxQty = getStorefrontCartCapacity([], product, variationId, available);

  if (existing) {
    return current.map((item) =>
      item.cartId === cartId ? { ...item, maxQty, unitPrice, quantity: item.quantity + quantityToAdd } : item,
    );
  }

  return [
    ...current,
    {
      ...product,
      cartId,
      variationId,
      variationAttribute: variation ? (product.variation_attribute_name ?? null) : null,
      variationValue: variation?.attribute_value ?? null,
      sku: variation?.sku,
      maxQty,
      quantity: quantityToAdd,
      optionIds: [...optionIds],
      optionSummary,
      unitPrice,
    },
  ];
}

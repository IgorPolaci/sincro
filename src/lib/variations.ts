export type CatalogVariation = {
  id: string;
  product_id: string;
  sku: string;
  attribute_value: string;
  price: number;
  available: number;
  active: boolean;
};

const IRREGULAR_PLURALS: Record<string, string> = {
  sabor: "sabores",
  cor: "cores",
  tamanho: "tamanhos",
  modelo: "modelos",
  tipo: "tipos",
  volume: "volumes",
  voltagem: "voltagens",
  capacidade: "capacidades",
  versao: "versoes",
  versão: "versões",
  edicao: "edicoes",
  edição: "edições",
  opcao: "opções",
  opção: "opções",
  variacao: "variações",
  variação: "variações",
};

/**
 * Pluralizes a Portuguese attribute label cleanly (e.g. "Sabor" -> "sabores", "Cor" -> "cores").
 */
export function pluralizeVariationAttribute(attributeName?: string | null): string {
  const cleaned = (attributeName ?? "").trim().toLowerCase();
  if (!cleaned) return "opções";
  if (IRREGULAR_PLURALS[cleaned]) return IRREGULAR_PLURALS[cleaned];
  if (cleaned.endsWith("m")) return `${cleaned.slice(0, -1)}ns`;
  if (cleaned.endsWith("ão")) return `${cleaned.slice(0, -2)}ões`;
  if (cleaned.endsWith("r") || cleaned.endsWith("z")) return `${cleaned}es`;
  if (cleaned.endsWith("al") || cleaned.endsWith("el") || cleaned.endsWith("ol") || cleaned.endsWith("ul")) {
    return `${cleaned.slice(0, -1)}is`;
  }
  if (cleaned.endsWith("s")) return cleaned;
  return `${cleaned}s`;
}

/**
 * Formats availability count for a variable storefront card:
 * 0 -> "Esgotado"
 * 1 -> "1 sabor disponível"
 * N -> "N sabores disponíveis"
 */
export function formatVariationAvailability(attributeName: string | null | undefined, buyableCount: number): string {
  if (buyableCount <= 0) return "Esgotado";
  const singular = (attributeName ?? "").trim().toLowerCase() || "opção";
  if (buyableCount === 1) {
    return `1 ${singular} disponível`;
  }
  return `${buyableCount} ${pluralizeVariationAttribute(attributeName)} disponíveis`;
}

export function computeVariablePricing(variations: ReadonlyArray<Pick<CatalogVariation, "price" | "available" | "active">>) {
  const active = variations.filter((v) => v.active);
  const buyable = active.filter((v) => v.available > 0);
  const pool = buyable.length > 0 ? buyable : active;
  if (pool.length === 0) {
    return {
      buyableCount: 0,
      minBuyablePrice: 0,
      maxBuyablePrice: 0,
      hasPriceRange: false,
      totalAvailable: 0,
    };
  }
  const prices = pool.map((v) => Number(v.price));
  const minBuyablePrice = Math.min(...prices);
  const maxBuyablePrice = Math.max(...prices);
  const totalAvailable = active.reduce((sum, v) => sum + Math.max(0, Number(v.available) || 0), 0);
  return {
    buyableCount: buyable.length,
    minBuyablePrice,
    maxBuyablePrice,
    hasPriceRange: buyable.length > 0 && minBuyablePrice < maxBuyablePrice,
    totalAvailable,
  };
}

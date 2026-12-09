export const PRODUCT_SLUG_MIN_LENGTH = 2;
export const PRODUCT_SLUG_MAX_LENGTH = 180;
export const PRODUCT_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Normaliza o endereço (slug) de produto removendo acentos, convertendo para minúsculas,
 * substituindo sequências não alfanuméricas por hífen simples e removendo hífens das pontas.
 */
export function normalizeProductSlug(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Sugere um endereço (slug) a partir do nome comercial ou do nome interno do produto,
 * respeitando o limite máximo sem deixar hífen pendente no final.
 */
export function suggestProductSlug(displayName?: string | null, fallbackName?: string | null): string {
  const source = displayName?.trim() ? displayName : (fallbackName ?? "");
  return normalizeProductSlug(source).slice(0, PRODUCT_SLUG_MAX_LENGTH).replace(/-+$/g, "");
}

/**
 * Verifica se o slug já normalizado atende ao tamanho (2 a 180) e formato seguro.
 */
export function isValidProductSlug(slug: string): boolean {
  return (
    slug.length >= PRODUCT_SLUG_MIN_LENGTH &&
    slug.length <= PRODUCT_SLUG_MAX_LENGTH &&
    PRODUCT_SLUG_REGEX.test(slug)
  );
}

export const BRAND_NAME = "MH Informática e Celulares";

/** Replaces legacy Sincro brand labels while preserving customized company names. */
export function normalizeBrandName(name?: string | null, fallback = BRAND_NAME) {
  const trimmed = name?.trim();
  if (!trimmed) return fallback;
  if (/^sincro(\s+(assist[êe]ncia|sneakers|inform[áa]tica\s+e\s+celulares))?$/i.test(trimmed)) {
    return BRAND_NAME;
  }
  return trimmed.replace(/sincro(\s+inform[áa]tica\s+e\s+celulares)?/gi, BRAND_NAME);
}

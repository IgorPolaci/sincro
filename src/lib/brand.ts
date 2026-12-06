export const BRAND_NAME = "MH Informática e Celulares";

export const MH_BRAND = {
  name: BRAND_NAME,
  tagline: "Assistência Técnica · Informática e Celulares",
  logo: "/brand/mh-logo.png",
  mark: "/brand/mh-mark.png",
  mono: "/brand/mh-logo-mono.png",
  monogram: "/brand/mh-monogram.png",
  whatsapp: "",
  hours: "",
  heroTitle: "Bancada em dia, cliente satisfeito.",
  heroSubtitle: "",
  // IMPORTANTE: validar texto com advogado antes de usar em produção.
  abandonPolicy:
    "Aparelhos não retirados em até 90 dias podem ser destinados conforme o termo de serviço assinado.",
  abandonPolicyDays: 90,
  autoNotify: false,
} as const;

/** Replaces legacy Sincro brand labels while preserving customized company names. */
export function normalizeBrandName(name?: string | null, fallback = BRAND_NAME) {
  const trimmed = name?.trim();
  if (!trimmed) return fallback;
  if (/^sincro(\s+(assist[êe]ncia|sneakers|inform[áa]tica\s+e\s+celulares))?$/i.test(trimmed)) {
    return BRAND_NAME;
  }
  return trimmed.replace(/sincro(\s+inform[áa]tica\s+e\s+celulares)?/gi, BRAND_NAME);
}

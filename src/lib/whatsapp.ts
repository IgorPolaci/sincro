/**
 * Utilitários de normalização de telefone BR e links `wa.me` para WhatsApp.
 */

export function normalizeBrPhone(raw: string | null | undefined): string | null {
  if (!raw) return null;

  let digits = raw.replace(/\D/g, "").replace(/^0+/, "");
  if (!digits) return null;

  if (digits.startsWith("55") && digits.length > 11) {
    digits = `55${digits.slice(2).replace(/^0+/, "")}`;
  } else if (!digits.startsWith("55") || digits.length <= 11) {
    digits = `55${digits}`;
  }

  if (digits.length < 12 || digits.length > 13) {
    return null;
  }

  const ddd = digits.slice(2, 4);
  if (ddd === "00" || ddd.startsWith("0")) {
    return null;
  }

  return digits;
}

export function buildWhatsAppUrl(
  phone: string | null | undefined,
  text?: string,
): string | null {
  const normalized = normalizeBrPhone(phone);
  if (!normalized) return null;

  const trimmedText = text?.trim();
  if (!trimmedText) {
    return `https://wa.me/${normalized}`;
  }

  return `https://wa.me/${normalized}?text=${encodeURIComponent(trimmedText)}`;
}

export function contactPhone(contact: {
  whatsapp?: string | null;
  phone?: string | null;
}): string | null {
  return normalizeBrPhone(contact.whatsapp) ?? normalizeBrPhone(contact.phone);
}

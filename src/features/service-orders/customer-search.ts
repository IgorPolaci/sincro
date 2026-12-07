export type CustomerOption = {
  id: string;
  name: string;
  document: string | null;
  phone: string | null;
  whatsapp: string | null;
};

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function onlyDigits(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "");
}

function sanitizePostgrestPattern(value: string): string {
  return value.replace(/[,%()*\\]/g, " ").replace(/\s+/g, " ").trim();
}

export function buildCustomerSearchOrFilter(rawQuery: string): string | null {
  const text = sanitizePostgrestPattern(rawQuery);
  const digits = onlyDigits(rawQuery);

  if (!text && digits.length < 2) {
    return null;
  }

  const clauses = new Set<string>();

  if (text) {
    clauses.add(`name.ilike.%${text}%`);
    clauses.add(`document.ilike.%${text}%`);
    clauses.add(`phone.ilike.%${text}%`);
    clauses.add(`whatsapp.ilike.%${text}%`);
  }

  if (digits.length >= 2 && digits !== text) {
    clauses.add(`document.ilike.%${digits}%`);
    clauses.add(`phone.ilike.%${digits}%`);
    clauses.add(`whatsapp.ilike.%${digits}%`);
  }

  return Array.from(clauses).join(",");
}

export function filterCustomersLocally(
  customers: CustomerOption[],
  rawQuery: string,
): CustomerOption[] {
  const normalizedQuery = normalizeText(rawQuery);
  const digitQuery = onlyDigits(rawQuery);

  if (!normalizedQuery && !digitQuery) {
    return customers;
  }

  return customers.filter((customer) => {
    const normalizedName = normalizeText(customer.name);
    if (normalizedQuery && normalizedName.includes(normalizedQuery)) {
      return true;
    }

    const fields = [customer.document, customer.phone, customer.whatsapp];
    return fields.some((field) => {
      if (!field) return false;
      if (normalizedQuery && normalizeText(field).includes(normalizedQuery)) {
        return true;
      }
      if (digitQuery && onlyDigits(field).includes(digitQuery)) {
        return true;
      }
      return false;
    });
  });
}

export function formatCustomerMeta(customer: CustomerOption): string {
  const parts: string[] = [];
  if (customer.document?.trim()) {
    parts.push(`CPF/CNPJ: ${customer.document.trim()}`);
  }

  const contact = customer.whatsapp?.trim() || customer.phone?.trim();
  if (contact) {
    parts.push(`Tel: ${contact}`);
  } else if (
    customer.phone?.trim() &&
    customer.whatsapp?.trim() &&
    customer.phone.trim() !== customer.whatsapp.trim()
  ) {
    parts.push(`Tel: ${customer.phone.trim()}`);
  }

  return parts.join(" • ") || "Sem documento ou telefone cadastrado";
}

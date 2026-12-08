export function normalizeImei(value: string | null | undefined): string {
  return (value ?? "").replace(/\D/g, "").slice(0, 15);
}

export function validateImeiLuhn(value: string | null | undefined): boolean {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!/^\d{15}$/.test(digits)) return false;

  let sum = 0;
  for (let i = 0; i < 15; i += 1) {
    let digit = Number(digits[i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }

  return sum % 10 === 0;
}

export function formatImei(value: string | null | undefined): string {
  return normalizeImei(value);
}

export function maskImei(value: string | null | undefined): string {
  const digits = (value ?? "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length < 9) return "*".repeat(digits.length);
  return `${digits.slice(0, 6)}${"*".repeat(digits.length - 9)}${digits.slice(-3)}`;
}

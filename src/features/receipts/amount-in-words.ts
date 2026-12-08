const UNITS = [
  "",
  "um",
  "dois",
  "três",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
];

const TEENS = [
  "dez",
  "onze",
  "doze",
  "treze",
  "quatorze",
  "quinze",
  "dezesseis",
  "dezessete",
  "dezoito",
  "dezenove",
];

const TENS = [
  "",
  "",
  "vinte",
  "trinta",
  "quarenta",
  "cinquenta",
  "sessenta",
  "setenta",
  "oitenta",
  "noventa",
];

const HUNDREDS = [
  "",
  "cento",
  "duzentos",
  "trezentos",
  "quatrocentos",
  "quinhentos",
  "seiscentos",
  "setecentos",
  "oitocentos",
  "novecentos",
];

function groupToWords(n: number): string {
  if (n === 0) return "";
  if (n === 100) return "cem";

  const c = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];

  if (c > 0) parts.push(HUNDREDS[c]);

  if (rest >= 10 && rest <= 19) {
    parts.push(TEENS[rest - 10]);
  } else {
    const d = Math.floor(rest / 10);
    const u = rest % 10;
    if (d > 0) parts.push(TENS[d]);
    if (u > 0) parts.push(UNITS[u]);
  }

  return parts.join(" e ");
}

const SCALES: ReadonlyArray<{ singular: string; plural: string }> = [
  { singular: "", plural: "" },
  { singular: "mil", plural: "mil" },
  { singular: "milhão", plural: "milhões" },
  { singular: "bilhão", plural: "bilhões" },
];

function integerToWordsPtBr(value: number): string {
  if (value === 0) return "zero";

  const groups: number[] = [];
  let remaining = Math.floor(value);
  while (remaining > 0) {
    groups.push(remaining % 1000);
    remaining = Math.floor(remaining / 1000);
  }

  const parts: Array<{ scaleIndex: number; groupValue: number; text: string }> = [];

  for (let i = groups.length - 1; i >= 0; i -= 1) {
    const g = groups[i];
    if (g === 0) continue;

    if (i === 1 && g === 1) {
      parts.push({ scaleIndex: i, groupValue: g, text: "mil" });
    } else {
      const words = groupToWords(g);
      const scale = SCALES[i];
      if (!scale || i === 0) {
        parts.push({ scaleIndex: i, groupValue: g, text: words });
      } else {
        const scaleWord = g === 1 ? scale.singular : scale.plural;
        parts.push({ scaleIndex: i, groupValue: g, text: `${words} ${scaleWord}` });
      }
    }
  }

  if (parts.length === 1) {
    return parts[0].text;
  }

  let result = "";
  for (let idx = 0; idx < parts.length; idx += 1) {
    const current = parts[idx];
    if (idx === 0) {
      result = current.text;
      continue;
    }

    const isLast = idx === parts.length - 1;
    const g = current.groupValue;
    const useAnd =
      isLast &&
      (current.scaleIndex === 0
        ? g < 100 || g % 100 === 0
        : parts.length === 2);

    result += useAnd ? ` e ${current.text}` : ` ${current.text}`;
  }

  return result;
}

export function amountCentsToWordsPtBr(rawCents: number): string {
  if (!Number.isFinite(rawCents) || rawCents <= 0) {
    return "zero reais";
  }

  const centsTotal = Math.min(Math.round(rawCents), 999_999_999_999);
  const integerPart = Math.floor(centsTotal / 100);
  const centsPart = centsTotal % 100;

  const segments: string[] = [];

  if (integerPart > 0) {
    const integerWords = integerToWordsPtBr(integerPart);
    const endsWithLargeScale = integerPart >= 1_000_000 && integerPart % 1_000_000 === 0;
    const unitLabel = integerPart === 1 ? "real" : endsWithLargeScale ? "de reais" : "reais";
    segments.push(`${integerWords} ${unitLabel}`);
  }

  if (centsPart > 0) {
    const centsWords = integerToWordsPtBr(centsPart);
    const centsLabel = centsPart === 1 ? "centavo" : "centavos";
    segments.push(`${centsWords} ${centsLabel}`);
  }

  return segments.join(" e ");
}

export function amountToWordsPtBr(value: number): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "zero reais";
  }
  return amountCentsToWordsPtBr(Math.round(value * 100));
}

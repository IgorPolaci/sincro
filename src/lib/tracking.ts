import {
  FUNNEL_GROUPS,
  groupOfStatus,
  isCancelledStatus,
  type FunnelGroupId,
} from "@/features/service-orders/dashboard-config";
import { getPublicMhOrigin } from "@/lib/domains";

const TOKEN_HEX_REGEX = /^[a-f0-9]{16,64}$/i;
const TRACKING_PATH_REGEX = /^\/acompanhar\/([^/?#]+)\/?$/i;

export function extractTrackingToken(
  rawToken: string | null | undefined,
): string | null {
  if (!rawToken) return null;

  let decoded = rawToken;
  try {
    decoded = decodeURIComponent(rawToken);
  } catch {
    decoded = rawToken;
  }

  const trimmed = decoded.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/^([a-f0-9]{16,64})(?:$|[\s.,;:!?)—–-])/i);
  return match ? match[1].toLowerCase() : null;
}

/**
 * Extracts a valid O.S. tracking token from user-pasted text:
 * accepts either a pure hex token or an http(s)/relative URL strictly pointing to /acompanhar/<token>.
 * Rejects unknown routes, extra path segments, non-http protocols, and malformed tokens.
 */
export function extractTrackingTokenFromInput(
  rawInput: string | null | undefined,
): string | null {
  const trimmed = rawInput?.trim();
  if (!trimmed) return null;

  if (TOKEN_HEX_REGEX.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  if (trimmed.startsWith("/")) {
    try {
      const parsed = new URL(trimmed, "https://mh.invalid");
      if (parsed.origin !== "https://mh.invalid") return null;
      const pathMatch = parsed.pathname.match(TRACKING_PATH_REGEX);
      if (!pathMatch) return null;
      const candidate = safeDecodeSegment(pathMatch[1]);
      return TOKEN_HEX_REGEX.test(candidate) ? candidate.toLowerCase() : null;
    } catch {
      return null;
    }
  }

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("acompanhar/")) {
    return extractTrackingTokenFromInput(`/${trimmed}`);
  }

  let candidateUrl: URL | null = null;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      candidateUrl = new URL(trimmed);
    } catch {
      return null;
    }
  } else if (/^[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?\/acompanhar\//i.test(trimmed)) {
    try {
      candidateUrl = new URL(`https://${trimmed}`);
    } catch {
      return null;
    }
  }

  if (!candidateUrl || (candidateUrl.protocol !== "http:" && candidateUrl.protocol !== "https:")) {
    return null;
  }

  const pathMatch = candidateUrl.pathname.match(TRACKING_PATH_REGEX);
  if (!pathMatch) return null;

  const segment = safeDecodeSegment(pathMatch[1]);
  return TOKEN_HEX_REGEX.test(segment) ? segment.toLowerCase() : null;
}

function safeDecodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment).trim();
  } catch {
    return segment.trim();
  }
}

export function trackingUrl(
  token: string | null | undefined,
  origin?: string | null,
): string | null {
  const cleanToken = token?.trim();
  if (!cleanToken) return null;

  const baseCandidate =
    origin?.trim() ||
    getPublicMhOrigin() ||
    (typeof window !== "undefined" ? window.location.origin : "");

  const cleanBase = baseCandidate.replace(/\/+$/, "");
  const path = `/acompanhar/${encodeURIComponent(cleanToken)}`;
  return cleanBase ? `${cleanBase}${path}` : path;
}

export type PublicStepId = FunnelGroupId | "cancelado";

export type PublicStepInfo = {
  id: PublicStepId;
  label: string;
  stepIndex: number;
  isCancelled: boolean;
  customerMessage: string;
};

const CUSTOMER_STAGE_MESSAGES: Record<PublicStepId, string> = {
  recebido: "Recebemos seu equipamento e ele está na fila para diagnóstico técnico.",
  em_analise: "Nossa bancada está analisando seu equipamento para preparar o orçamento.",
  aguardando_aprovacao:
    "Seu orçamento está pronto e aguarda sua aprovação para iniciarmos o reparo.",
  aguardando_peca:
    "Seu reparo está aprovado e estamos aguardando a chegada da peça necessária.",
  em_reparo: "Seu aparelho está em reparo com nossa equipe técnica.",
  pronto: "Boas notícias! Seu equipamento está pronto para retirada.",
  entregue: "Equipamento entregue e atendimento concluído.",
  outros: "Seu equipamento está em atendimento pela nossa equipe técnica.",
  cancelado: "Esta ordem de serviço foi cancelada ou estornada.",
};

export function stepFromStatus(
  statusCode: string | null | undefined,
): PublicStepInfo {
  if (isCancelledStatus(statusCode)) {
    return {
      id: "cancelado",
      label: "Cancelado",
      stepIndex: -1,
      isCancelled: true,
      customerMessage: CUSTOMER_STAGE_MESSAGES.cancelado,
    };
  }

  const group = groupOfStatus(statusCode);
  const id: PublicStepId = group?.id ?? "outros";
  const index = FUNNEL_GROUPS.findIndex((g) => g.id === id);

  return {
    id,
    label: group?.label ?? "Em atendimento",
    stepIndex: index >= 0 ? index : 0,
    isCancelled: false,
    customerMessage: CUSTOMER_STAGE_MESSAGES[id],
  };
}

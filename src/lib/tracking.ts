import {
  FUNNEL_GROUPS,
  groupOfStatus,
  isCancelledStatus,
  type FunnelGroupId,
} from "@/features/service-orders/dashboard-config";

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

export function trackingUrl(
  token: string | null | undefined,
  origin?: string | null,
): string | null {
  const cleanToken = token?.trim();
  if (!cleanToken) return null;

  const baseCandidate =
    origin?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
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

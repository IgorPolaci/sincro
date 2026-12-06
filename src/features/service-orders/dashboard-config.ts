/**
 * Fonte única da verdade para agrupamentos de status e constantes do painel/relatórios
 * da Assistência Técnica. Nunca hardcode códigos de status fora deste arquivo.
 */

export const DELIVERED_STATUS_CODES = ["FATURADO", "FECHADO"] as const;
export const CLOSED_DELIVERY_STATUS_CODE = "FECHADO" as const;
export const QUOTE_APPROVED_STATUS_CODE = "ORCAMENTO_APROVADO" as const;
export const CANCELLED_STATUS_CODE = "CANCELADO" as const;
export const CANCELLED_STATUS_CODES = ["CANCELADO", "ESTORNADO"] as const;
export const CLOSED_STATUS_CODES = [
  ...DELIVERED_STATUS_CODES,
  ...CANCELLED_STATUS_CODES,
] as const;

export const READY_STATUS_CODES = ["AGUARDANDO_RETIRADA"] as const;
export const QUOTE_PENDING_STATUS_CODES = ["AGUARDANDO_APROVACAO"] as const;
export const PARTS_WAITING_STATUS_CODES = ["AGUARDANDO_PECA"] as const;
export const WARRANTY_STATUS_CODES = ["GARANTIA"] as const;
export const REOPENED_STATUS_CODES = ["REABERTO"] as const;
export const PRIORITY_STATUS_CODES = [
  ...WARRANTY_STATUS_CODES,
  ...REOPENED_STATUS_CODES,
] as const;
export const REPAIR_STATUS_CODES = [
  "ORCAMENTO_APROVADO",
  "SERVICO_INICIADO",
  "REABERTO",
  "GARANTIA",
] as const;

export type FunnelTone = "primary" | "amber" | "cyan" | "emerald" | "red" | "muted";

export type FunnelGroupId =
  | "recebido"
  | "em_analise"
  | "aguardando_aprovacao"
  | "aguardando_peca"
  | "em_reparo"
  | "pronto"
  | "entregue"
  | "outros";

export type FunnelGroup = {
  id: FunnelGroupId;
  label: string;
  codes: readonly string[];
  tone: FunnelTone;
};

export const FUNNEL_GROUPS: readonly FunnelGroup[] = [
  {
    id: "recebido",
    label: "Recebido",
    codes: ["ORCAMENTO_PENDENTE"],
    tone: "amber",
  },
  {
    id: "em_analise",
    label: "Em análise",
    codes: ["EM_ORCAMENTO"],
    tone: "cyan",
  },
  {
    id: "aguardando_aprovacao",
    label: "Aguardando aprovação",
    codes: ["AGUARDANDO_APROVACAO"],
    tone: "amber",
  },
  {
    id: "aguardando_peca",
    label: "Aguardando peça",
    codes: ["AGUARDANDO_PECA"],
    tone: "amber",
  },
  {
    id: "em_reparo",
    label: "Em reparo",
    codes: ["ORCAMENTO_APROVADO", "SERVICO_INICIADO", "REABERTO", "GARANTIA"],
    tone: "primary",
  },
  {
    id: "pronto",
    label: "Pronto",
    codes: ["AGUARDANDO_RETIRADA"],
    tone: "emerald",
  },
  {
    id: "entregue",
    label: "Entregue",
    codes: ["FATURADO", "FECHADO"],
    tone: "emerald",
  },
] as const;

/** Grupo fallback para status customizados (`CUSTOM_*`); só exibido no funil quando há O.S. */
export const OTHER_FUNNEL_GROUP: FunnelGroup = {
  id: "outros",
  label: "Outros",
  codes: [],
  tone: "muted",
};

export const FUNNEL_GROUP_IDS = [
  "recebido",
  "em_analise",
  "aguardando_aprovacao",
  "aguardando_peca",
  "em_reparo",
  "pronto",
  "entregue",
  "outros",
] as const satisfies readonly FunnelGroupId[];

/** Etapas intermediárias elegíveis para destaque de gargalo no funil. */
export const BOTTLENECK_ELIGIBLE_GROUP_IDS = [
  "em_analise",
  "aguardando_aprovacao",
  "aguardando_peca",
  "em_reparo",
  "pronto",
] as const satisfies readonly FunnelGroupId[];

/** Etapas de bancada monitoradas para detectar O.S. paradas sem movimentação. */
export const BENCH_STUCK_GROUP_IDS = [
  "recebido",
  "em_analise",
  "aguardando_peca",
  "em_reparo",
] as const satisfies readonly FunnelGroupId[];

export const BENCH_STUCK_DAYS = 3;

const CANCELLED_SET = new Set<string>(CANCELLED_STATUS_CODES);
const DELIVERED_SET = new Set<string>(DELIVERED_STATUS_CODES);
const CLOSED_SET = new Set<string>(CLOSED_STATUS_CODES);
const READY_SET = new Set<string>(READY_STATUS_CODES);

/** Retorna o grupo do funil para um código de status; `null` para cancelado/estornado. */
export function groupOfStatus(code: string | null | undefined): FunnelGroup | null {
  const normalized = code?.trim().toUpperCase();
  if (!normalized || CANCELLED_SET.has(normalized)) {
    return null;
  }

  for (const group of FUNNEL_GROUPS) {
    if (group.codes.includes(normalized)) {
      return group;
    }
  }

  return OTHER_FUNNEL_GROUP;
}

export function getFunnelGroupById(id: string | null | undefined): FunnelGroup | null {
  if (!id) return null;
  if (id === OTHER_FUNNEL_GROUP.id) return OTHER_FUNNEL_GROUP;
  return FUNNEL_GROUPS.find((group) => group.id === id) ?? null;
}

export function matchesFunnelGroup(
  statusCode: string | null | undefined,
  groupId: FunnelGroupId,
): boolean {
  return groupOfStatus(statusCode)?.id === groupId;
}

/** O.S. em aberto (exclui FATURADO, FECHADO, CANCELADO e ESTORNADO). */
export function isOpenStatus(code: string | null | undefined): boolean {
  const normalized = code?.trim().toUpperCase();
  if (!normalized) return false;
  return !CLOSED_SET.has(normalized);
}

/** O.S. entregue/concluída (FATURADO ou FECHADO). */
export function isDeliveredStatus(code: string | null | undefined): boolean {
  const normalized = code?.trim().toUpperCase();
  if (!normalized) return false;
  return DELIVERED_SET.has(normalized);
}

/** O.S. pronta para retirada (AGUARDANDO_RETIRADA). */
export function isReadyStatus(code: string | null | undefined): boolean {
  const normalized = code?.trim().toUpperCase();
  if (!normalized) return false;
  return READY_SET.has(normalized);
}

/** O.S. cancelada ou estornada. */
export function isCancelledStatus(code: string | null | undefined): boolean {
  const normalized = code?.trim().toUpperCase();
  if (!normalized) return false;
  return CANCELLED_SET.has(normalized);
}

export const BOARD_QUICK_FILTER_IDS = [
  "late",
  "due_today",
  "no_deadline",
  "stale_pickup",
  "quote_pending",
  "warranty",
  "pickup_today",
] as const;

export type BoardQuickFilter = (typeof BOARD_QUICK_FILTER_IDS)[number];

export const BOARD_QUICK_FILTERS: Record<BoardQuickFilter, { label: string }> = {
  late: { label: "Atrasadas" },
  due_today: { label: "Prazo hoje" },
  no_deadline: { label: "Sem prazo" },
  stale_pickup: { label: "Retirada parada (+7d)" },
  quote_pending: { label: "Orçamento pendente (+48h)" },
  warranty: { label: "Garantia" },
  pickup_today: { label: "Retirada hoje" },
};

/** Limiares (em dias) para alertas de equipamentos aguardando retirada. */
export const STALE_PICKUP_DAYS = [7, 15, 30] as const;

/** Prefixo padrão da nota interna registrada ao cobrar retirada do cliente. */
export const STALE_PICKUP_NOTE_PREFIX = "Cobrança de retirada" as const;

/** Horas sem resposta para destacar orçamentos pendentes de aprovação. */
export const QUOTE_STALE_HOURS = 48;

/** Motivos padronizados para recusa de orçamento (alimentam relatórios). */
export const QUOTE_REJECTION_REASONS = [
  "Preço alto",
  "Sem interesse",
  "Vai comprar outro",
  "Sem resposta",
  "Outro",
] as const;

/** Faixas de valor para análise de conversão de orçamento. */
export const QUOTE_VALUE_BUCKETS = [
  { id: "ate_150", label: "Até R$ 150", min: 0, max: 150 },
  { id: "150_400", label: "R$ 150 a R$ 400", min: 150, max: 400 },
  { id: "acima_400", label: "Acima de R$ 400", min: 400, max: null },
] as const;

/** Limiares de cobertura de estoque de peças (em semanas). */
export const PARTS_COVERAGE_LOW_WEEKS = 2;
export const PARTS_COVERAGE_HIGH_WEEKS = 12;

/** Fator acima da média da bancada para sinalizar sobrecarga de técnico. */
export const TECH_OVERLOAD_FACTOR = 1.5;

export type DefectCategory = {
  id: string;
  label: string;
  keywords: readonly string[];
};

export const DEFECT_KEYWORDS: readonly DefectCategory[] = [
  {
    id: "tela",
    label: "Tela / Display",
    keywords: [
      "tela",
      "display",
      "touch",
      "vidro",
      "trincad",
      "quebrad",
      "lcd",
      "oled",
      "amoled",
      "mancha",
      "listra",
      "sem imagem",
    ],
  },
  {
    id: "bateria",
    label: "Bateria",
    keywords: ["bateria", "descarreg", "inchad", "estufad", "autonomia", "viciad"],
  },
  {
    id: "conector",
    label: "Conector de carga",
    keywords: [
      "conector",
      "nao carrega",
      "não carrega",
      "carregamento",
      "carregar",
      "usb",
      "tipo c",
      "lightning",
      "jack",
      "dc jack",
    ],
  },
  {
    id: "placa",
    label: "Placa / Não liga",
    keywords: [
      "placa",
      "nao liga",
      "não liga",
      "curto",
      "reinicia",
      "desliga",
      "morto",
      "superaquec",
      "esquent",
    ],
  },
  {
    id: "software",
    label: "Software",
    keywords: [
      "software",
      "sistema",
      "format",
      "travando",
      "lento",
      "virus",
      "vírus",
      "ios",
      "android",
      "windows",
      "boot",
      "atualiza",
      "conta",
      "senh",
    ],
  },
  {
    id: "oxidacao",
    label: "Água / Oxidação",
    keywords: ["agua", "água", "molhou", "molhad", "oxida", "liquido", "líquido", "umidade"],
  },
  {
    id: "camera",
    label: "Câmera",
    keywords: ["camera", "câmera", "lente", "foco", "selfie", "traseira", "frontal"],
  },
  {
    id: "audio",
    label: "Alto-falante / Microfone",
    keywords: [
      "alto-falante",
      "alto falante",
      "falante",
      "microfone",
      "audio",
      "áudio",
      "som",
      "chiando",
      "mudo",
      "auricular",
    ],
  },
  {
    id: "botoes",
    label: "Botões",
    keywords: ["botao", "botão", "botoes", "botões", "power", "volume", "home", "tecla", "teclado"],
  },
  {
    id: "outros",
    label: "Outros",
    keywords: [],
  },
] as const;

/** Classifica o defeito relatado na primeira categoria correspondente (ou "Outros"). */
export function classifyDefect(reportedDefect: string | null | undefined): DefectCategory {
  const normalized = (reportedDefect ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");

  if (!normalized) {
    return DEFECT_KEYWORDS[DEFECT_KEYWORDS.length - 1];
  }

  for (const category of DEFECT_KEYWORDS) {
    if (category.keywords.length === 0) continue;
    const matched = category.keywords.some((kw) => {
      const normalizedKw = kw
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("pt-BR");
      return normalized.includes(normalizedKw);
    });
    if (matched) return category;
  }

  return DEFECT_KEYWORDS[DEFECT_KEYWORDS.length - 1];
}

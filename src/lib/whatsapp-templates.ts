import { MH_BRAND } from "@/lib/brand";

export type WhatsAppTemplateParams = {
  customerName?: string | null;
  orderNumber: string;
  equipmentName?: string | null;
  trackingUrl?: string | null;
};

export type PickupReminderTone = "friendly" | "firm" | "final";

function greeting(customerName?: string | null): string {
  const firstName = customerName?.trim().split(/\s+/)[0];
  return firstName ? `Olá, ${firstName}!` : "Olá!";
}

function equipmentLabel(equipmentName?: string | null): string {
  const trimmed = equipmentName?.trim();
  return trimmed ? ` (${trimmed})` : "";
}

function withTrackingAndSignature(lines: string[], trackingUrl?: string | null): string {
  lines.push(`— ${MH_BRAND.name}`);
  const cleanUrl = trackingUrl?.trim();
  if (cleanUrl) {
    lines.push("", "Acompanhe sua O.S.:", cleanUrl);
  }
  return lines.join("\n");
}

export function ready(params: WhatsAppTemplateParams): string {
  return withTrackingAndSignature(
    [
      `${greeting(params.customerName)} Boas notícias: sua O.S. ${params.orderNumber}${equipmentLabel(params.equipmentName)} está pronta para retirada.`,
      "Estamos à disposição para entregá-la em horário comercial.",
    ],
    params.trackingUrl,
  );
}

export function delayed(params: WhatsAppTemplateParams): string {
  return withTrackingAndSignature(
    [
      `${greeting(params.customerName)} Passando para atualizar sobre sua O.S. ${params.orderNumber}${equipmentLabel(params.equipmentName)}.`,
      "Tivemos um pequeno atraso no prazo previsto, mas nossa bancada já está priorizando o atendimento. Assim que concluir, avisamos por aqui.",
    ],
    params.trackingUrl,
  );
}

export function quoteReminder(
  params: WhatsAppTemplateParams & { totalFormatted?: string | null },
): string {
  const valuePart = params.totalFormatted?.trim()
    ? ` no valor de ${params.totalFormatted.trim()}`
    : "";
  return withTrackingAndSignature(
    [
      `${greeting(params.customerName)} O orçamento da sua O.S. ${params.orderNumber}${equipmentLabel(params.equipmentName)}${valuePart} está aguardando sua aprovação.`,
      "Pode nos confirmar por aqui se deseja prosseguir com o serviço?",
    ],
    params.trackingUrl,
  );
}

export function pickupReminder(
  params: WhatsAppTemplateParams & {
    tone: PickupReminderTone;
    daysWaiting?: number | null;
  },
): string {
  const daysText =
    typeof params.daysWaiting === "number" && params.daysWaiting > 0
      ? ` há ${params.daysWaiting} dia${params.daysWaiting === 1 ? "" : "s"}`
      : "";

  if (params.tone === "final") {
    return withTrackingAndSignature(
      [
        `${greeting(params.customerName)} Aviso importante: sua O.S. ${params.orderNumber}${equipmentLabel(params.equipmentName)} aguarda retirada${daysText}.`,
        "Por favor, entre em contato ou compareça à loja para retirada o quanto antes.",
        MH_BRAND.abandonPolicy,
      ],
      params.trackingUrl,
    );
  }

  if (params.tone === "firm") {
    return withTrackingAndSignature(
      [
        `${greeting(params.customerName)} Lembramos que sua O.S. ${params.orderNumber}${equipmentLabel(params.equipmentName)} está pronta para retirada${daysText}.`,
        "Pedimos a gentileza de confirmar quando poderá passar para retirar seu equipamento.",
      ],
      params.trackingUrl,
    );
  }

  return withTrackingAndSignature(
    [
      `${greeting(params.customerName)} Tudo bem? Sua O.S. ${params.orderNumber}${equipmentLabel(params.equipmentName)} continua pronta para retirada${daysText}.`,
      "Quando puder, passe na loja para buscar seu equipamento!",
    ],
    params.trackingUrl,
  );
}

export function pickupScheduled(
  params: WhatsAppTemplateParams & { scheduledFormatted: string },
): string {
  return withTrackingAndSignature(
    [
      `${greeting(params.customerName)} Confirmamos o agendamento de retirada da sua O.S. ${params.orderNumber}${equipmentLabel(params.equipmentName)} para ${params.scheduledFormatted}.`,
      "Qualquer imprevisto, responda por aqui para reagendarmos.",
    ],
    params.trackingUrl,
  );
}

export const whatsappTemplates = {
  ready,
  delayed,
  quoteReminder,
  pickupReminder,
  pickupScheduled,
} as const;

import { z } from "zod";
import {
  endOfDaySP,
  getTodayDateStringSP,
  startOfDaySP,
} from "@/features/service-orders/dashboard-utils";

export const ASSISTANCE_REPORT_TABS = [
  { id: "pontualidade", label: "Pontualidade", href: "/relatorios/assistencia" },
  { id: "etapas", label: "Etapas", href: "/relatorios/assistencia/etapas" },
  { id: "garantia", label: "Garantia", href: "/relatorios/assistencia/garantia" },
  { id: "defeitos", label: "Defeitos e modelos", href: "/relatorios/assistencia/defeitos" },
  { id: "orcamentos", label: "Orçamentos", href: "/relatorios/assistencia/orcamentos" },
  { id: "lucro", label: "Lucro", href: "/relatorios/assistencia/lucro" },
  { id: "pecas", label: "Peças em falta", href: "/relatorios/assistencia/pecas" },
] as const;

const filtersSchema = z.object({
  from: z.iso.date().optional().catch(undefined),
  to: z.iso.date().optional().catch(undefined),
  tecnico: z
    .union([z.uuid(), z.literal("none")])
    .optional()
    .catch(undefined),
});

export type AssistanceReportFilters = {
  from: string;
  to: string;
  start: Date;
  end: Date;
  fromIso: string;
  toIso: string;
  tecnico?: string;
};

export function parseAssistanceReportFilters(
  raw: Record<string, string | undefined>,
  now: Date = new Date(),
): AssistanceReportFilters {
  const todaySP = getTodayDateStringSP(now);
  const monthStartSP = `${todaySP.slice(0, 7)}-01`;

  const parsed = filtersSchema.parse({
    from: raw.from?.trim() || undefined,
    to: raw.to?.trim() || undefined,
    tecnico: raw.tecnico?.trim() || undefined,
  });

  let from = parsed.from ?? monthStartSP;
  let to = parsed.to ?? todaySP;
  if (from > to) {
    [from, to] = [to, from];
  }

  const start = startOfDaySP(`${from}T12:00:00Z`);
  const end = endOfDaySP(`${to}T12:00:00Z`);

  return {
    from,
    to,
    start,
    end,
    fromIso: start.toISOString(),
    toIso: end.toISOString(),
    tecnico: parsed.tecnico,
  };
}

export function buildAssistanceReportQueryString(
  filters: Pick<AssistanceReportFilters, "from" | "to" | "tecnico">,
): string {
  const search = new URLSearchParams();
  search.set("from", filters.from);
  search.set("to", filters.to);
  if (filters.tecnico) {
    search.set("tecnico", filters.tecnico);
  }
  return search.toString();
}

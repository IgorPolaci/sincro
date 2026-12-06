import { describe, expect, it } from "vitest";
import {
  ageBucket,
  bucketQuoteAge,
  bucketStalePickups,
  buildAlerts,
  classifyDelivery,
  classifyPickup,
  computeFunnel,
  computeSla,
  computeTechLoad,
  computeTriageSummary,
  countCriticalAlerts,
  daysBetween,
  endOfDaySP,
  formatAge,
  formatDurationDH,
  formatTodayHourSP,
  hoursBetween,
  isDueToday,
  isLate,
  maskCustomerName,
  monthRangeSP,
  selectPriorityOrders,
  selectStuckBenchOrders,
  startOfDaySP,
} from "./dashboard-utils";

describe("dashboard-utils", () => {
  describe("ageBucket", () => {
    it("classifica corretamente os limiares 7, 15 e 30 dias", () => {
      expect(ageBucket(0)).toMatchObject({ id: "recent", tone: "emerald", reminderTone: null });
      expect(ageBucket(6.9)).toMatchObject({ id: "recent", tone: "emerald", reminderTone: null });
      expect(ageBucket(7)).toMatchObject({ id: "7_14", tone: "cyan", reminderTone: "friendly" });
      expect(ageBucket(14)).toMatchObject({ id: "7_14", tone: "cyan", reminderTone: "friendly" });
      expect(ageBucket(15)).toMatchObject({ id: "15_29", tone: "amber", reminderTone: "firm" });
      expect(ageBucket(29)).toMatchObject({ id: "15_29", tone: "amber", reminderTone: "firm" });
      expect(ageBucket(30)).toMatchObject({ id: "30_plus", tone: "red", reminderTone: "final" });
      expect(ageBucket(60)).toMatchObject({ id: "30_plus", tone: "red", reminderTone: "final" });
    });
  });

  describe("isLate e isDueToday (America/Sao_Paulo)", () => {
    const now = new Date("2026-12-06T15:00:00Z"); // 12:00 em São Paulo (UTC-3)

    it("detecta atraso apenas para O.S. em aberto e prazo vencido", () => {
      expect(isLate("2026-12-06T14:59:59Z", "SERVICO_INICIADO", now)).toBe(true);
      expect(isLate("2026-12-06T15:00:01Z", "SERVICO_INICIADO", now)).toBe(false);
      expect(isLate("2026-12-06T10:00:00Z", "FATURADO", now)).toBe(false);
      expect(isLate("2026-12-06T10:00:00Z", "CANCELADO", now)).toBe(false);
      expect(isLate(null, "SERVICO_INICIADO", now)).toBe(false);
    });

    it("respeita fronteira de meia-noite em America/Sao_Paulo para isDueToday", () => {
      // 2026-12-06 00:00 SP = 2026-12-06T03:00:00Z
      // 2026-12-06 23:59:59.999 SP = 2026-12-07T02:59:59.999Z
      expect(isDueToday("2026-12-06T02:59:59Z", "EM_ORCAMENTO", now)).toBe(false);
      expect(isDueToday("2026-12-06T03:00:00Z", "EM_ORCAMENTO", now)).toBe(true);
      expect(isDueToday("2026-12-07T02:30:00Z", "AGUARDANDO_RETIRADA", now)).toBe(true);
      expect(isDueToday("2026-12-07T03:00:00Z", "AGUARDANDO_RETIRADA", now)).toBe(false);
      expect(isDueToday("2026-12-06T18:00:00Z", "FECHADO", now)).toBe(false);
    });
  });

  describe("startOfDaySP, endOfDaySP, monthRangeSP, diffs e formatAge", () => {
    it("calcula início/fim de dia e intervalo mensal em São Paulo", () => {
      // 2026-12-07T01:00:00Z ainda é 2026-12-06 22:00 em SP
      const refLateNightSP = new Date("2026-12-07T01:00:00Z");
      expect(startOfDaySP(refLateNightSP).toISOString()).toBe("2026-12-06T03:00:00.000Z");
      expect(endOfDaySP(refLateNightSP).toISOString()).toBe("2026-12-07T02:59:59.999Z");

      const currentMonth = monthRangeSP(0, refLateNightSP);
      expect(currentMonth).toMatchObject({
        year: 2026,
        month: 12,
        startIso: "2026-12-01T03:00:00.000Z",
        endIso: "2027-01-01T02:59:59.999Z",
      });

      const nextMonth = monthRangeSP(1, refLateNightSP);
      expect(nextMonth).toMatchObject({
        year: 2027,
        month: 1,
        startIso: "2027-01-01T03:00:00.000Z",
        endIso: "2027-02-01T02:59:59.999Z",
      });

      const prevMonth = monthRangeSP(-1, refLateNightSP);
      expect(prevMonth).toMatchObject({ year: 2026, month: 11 });
    });

    it("calcula horas, dias e formata idade", () => {
      const ref = new Date("2026-12-06T15:00:00Z");
      expect(hoursBetween("2026-12-06T12:00:00Z", ref)).toBe(3);
      expect(daysBetween("2026-12-04T15:00:00Z", ref)).toBe(2);
      expect(formatAge("2026-12-06T14:59:40Z", ref)).toBe("agora");
      expect(formatAge("2026-12-06T14:15:00Z", ref)).toBe("45 min");
      expect(formatAge("2026-12-06T10:00:00Z", ref)).toBe("5h");
      expect(formatAge("2026-12-05T15:00:00Z", ref)).toBe("1 dia");
      expect(formatAge("2026-12-01T15:00:00Z", ref)).toBe("5 dias");
      expect(formatAge(null, ref)).toBe("—");
    });
  });

  describe("classifyDelivery e formatTodayHourSP", () => {
    const now = new Date("2026-12-06T15:00:00Z"); // 12:00 em São Paulo (UTC-3)

    it("classifica entregas em late, today ou none respeitando status aberto e fuso SP", () => {
      expect(
        classifyDelivery(
          { estimated_delivery_at: "2026-12-06T14:00:00Z", status_code: "SERVICO_INICIADO" },
          now,
        ),
      ).toBe("late");

      expect(
        classifyDelivery(
          { estimated_delivery_at: "2026-12-06T18:00:00Z", status_code: "AGUARDANDO_RETIRADA" },
          now,
        ),
      ).toBe("today");

      expect(
        classifyDelivery(
          { estimated_delivery_at: "2026-12-07T02:30:00Z", status_code: "AGUARDANDO_RETIRADA" },
          now,
        ),
      ).toBe("today");

      expect(
        classifyDelivery(
          { estimated_delivery_at: "2026-12-07T15:00:00Z", status_code: "SERVICO_INICIADO" },
          now,
        ),
      ).toBe("none");

      expect(
        classifyDelivery({ estimated_delivery_at: null, status_code: "SERVICO_INICIADO" }, now),
      ).toBe("none");

      expect(
        classifyDelivery(
          { estimated_delivery_at: "2026-12-05T15:00:00Z", status_code: "FECHADO" },
          now,
        ),
      ).toBe("none");
    });

    it("formata horário de entrega de hoje em America/Sao_Paulo", () => {
      expect(formatTodayHourSP("2026-12-06T18:00:00Z")).toBe("hoje 15h");
      expect(formatTodayHourSP("2026-12-06T18:30:00Z")).toBe("hoje 15h30");
    });
  });

  describe("computeFunnel, bucketStalePickups e bucketQuoteAge", () => {
    const now = new Date("2026-12-06T15:00:00Z");

    it("agrega funil com entregues 30d, status customizado e identifica gargalo", () => {
      const funnel = computeFunnel(
        [
          { status_code: "ORCAMENTO_PENDENTE", status_entered_at: "2026-12-05T15:00:00Z", delivered_at: null },
          { status_code: "AGUARDANDO_PECA", status_entered_at: "2026-12-01T15:00:00Z", delivered_at: null },
          { status_code: "AGUARDANDO_PECA", status_entered_at: "2026-12-02T15:00:00Z", delivered_at: null },
          { status_code: "SERVICO_INICIADO", status_entered_at: "2026-12-05T15:00:00Z", delivered_at: null },
          { status_code: "FATURADO", status_entered_at: "2026-11-26T15:00:00Z", delivered_at: "2026-11-26T15:00:00Z" },
          { status_code: "FECHADO", status_entered_at: "2026-10-01T15:00:00Z", delivered_at: "2026-10-01T15:00:00Z" },
          { status_code: "CANCELADO", status_entered_at: "2026-12-01T15:00:00Z", delivered_at: null },
          { status_code: "CUSTOM_TERCEIRIZADO", status_entered_at: "2026-12-04T15:00:00Z", delivered_at: null },
        ],
        now,
      );

      expect(funnel.openCount).toBe(5);
      expect(funnel.delivered30dCount).toBe(1);
      expect(funnel.totalCount).toBe(6);
      expect(funnel.bottleneckId).toBe("aguardando_peca");
      expect(funnel.segments.find((s) => s.id === "outros")?.count).toBe(1);
      expect(funnel.segments.every((s) => s.widthPercent >= 8)).toBe(true);
    });

    it("agrupa aparelhos parados por faixa e soma saldo a receber", () => {
      const result = bucketStalePickups(
        [
          { ready_at: "2026-12-03T15:00:00Z", total: 200, advance_amount: 50 }, // 3d
          { ready_at: "2026-11-26T15:00:00Z", total: 100, advance_amount: 0 }, // 10d
          { ready_at: "2026-11-16T15:00:00Z", total: 300, advance_amount: 100 }, // 20d
          { ready_at: "2026-11-01T15:00:00Z", total: 150, advance_amount: 150 }, // 35d
        ],
        now,
      );

      expect(result.recent).toBe(1);
      expect(result["7_14"]).toBe(1);
      expect(result["15_29"]).toBe(1);
      expect(result["30_plus"]).toBe(1);
      expect(result.totalCount).toBe(4);
      expect(result.receivableTotal).toBe(450);
    });

    it("classifica idade de orçamentos pendentes acima de 48h", () => {
      expect(bucketQuoteAge(47)).toBeNull();
      expect(bucketQuoteAge(48)?.id).toBe("48_72h");
      expect(bucketQuoteAge(71.9)?.id).toBe("48_72h");
      expect(bucketQuoteAge(72)?.id).toBe("3_7d");
      expect(bucketQuoteAge(168)?.id).toBe("3_7d");
      expect(bucketQuoteAge(169)?.id).toBe("over_7d");
    });
  });

  describe("computeSla e computeTechLoad", () => {
    it("calcula SLA manualmente com 3 O.S., lida com mês vazio, sem prazo e virada de mês SP", () => {
      const ref = new Date("2026-12-10T15:00:00Z");

      const empty = computeSla([], ref);
      expect(empty.avgRepairHours).toBeNull();
      expect(empty.onTimePct).toBeNull();
      expect(empty.sparkline).toHaveLength(6);
      expect(formatDurationDH(empty.avgRepairHours)).toBe("—");

      // 3 O.S. no mês atual (Dez/2026) + 1 no mês anterior (Nov/2026) na fronteira SP
      const sla = computeSla(
        [
          // 24h entrada->pronto, entregue no prazo
          {
            created_at: "2026-12-02T12:00:00Z",
            ready_at: "2026-12-03T12:00:00Z",
            delivered_at: "2026-12-03T16:00:00Z",
            estimated_delivery_at: "2026-12-03T18:00:00Z",
          },
          // 48h entrada->pronto, entregue atrasada
          {
            created_at: "2026-12-04T12:00:00Z",
            ready_at: "2026-12-06T12:00:00Z",
            delivered_at: "2026-12-07T02:00:00Z", // 23h de 06/12 em SP (ainda Dez)
            estimated_delivery_at: "2026-12-06T18:00:00Z",
          },
          // 72h entrada->pronto, entregue sem prazo
          {
            created_at: "2026-12-05T12:00:00Z",
            ready_at: "2026-12-08T12:00:00Z",
            delivered_at: "2026-12-08T15:00:00Z",
            estimated_delivery_at: null,
          },
          // 2026-12-01T02:00:00Z = 2026-11-30 23:00 SP (mês anterior!)
          {
            created_at: "2026-11-29T02:00:00Z",
            ready_at: "2026-12-01T02:00:00Z", // 48h em Nov
            delivered_at: "2026-12-01T02:30:00Z",
            estimated_delivery_at: "2026-12-01T02:45:00Z", // 100% em Nov
          },
        ],
        ref,
      );

      // Média Dez: (24 + 48 + 72) / 3 = 48h = 2d 0h
      expect(sla.avgRepairHours).toBeCloseTo(48, 4);
      expect(formatDurationDH(sla.avgRepairHours)).toBe("2d 0h");
      expect(sla.prevAvgRepairHours).toBeCloseTo(48, 4);
      expect(sla.onTimePct).toBeCloseTo(50, 4);
      expect(sla.prevOnTimePct).toBeCloseTo(100, 4);
      expect(sla.onTimeDeltaPp).toBeCloseTo(-50, 4);
      expect(sla.deliveredWithoutDeadlineCount).toBe(1);
    });

    it("agrega carga por técnico, garante soma das abertas e detecta sobrecarga", () => {
      // Domingo 06/12/2026 15:00Z -> semana ISO começa em Seg 30/11/2026 03:00Z
      const now = new Date("2026-12-06T15:00:00Z");
      const tech1 = { id: "t1", name: "Carlos Silva" };
      const tech2 = { id: "t2", name: "Ana Souza" };

      const rows = [
        // 5 abertas para t1 (2 atrasadas, 1 aguardando peça)
        { assigned_technician_id: "t1", status_code: "SERVICO_INICIADO", estimated_delivery_at: "2026-12-05T15:00:00Z", delivered_at: null },
        { assigned_technician_id: "t1", status_code: "SERVICO_INICIADO", estimated_delivery_at: "2026-12-04T15:00:00Z", delivered_at: null },
        { assigned_technician_id: "t1", status_code: "AGUARDANDO_PECA", estimated_delivery_at: "2026-12-10T15:00:00Z", delivered_at: null },
        { assigned_technician_id: "t1", status_code: "EM_ORCAMENTO", estimated_delivery_at: null, delivered_at: null },
        { assigned_technician_id: "t1", status_code: "ORCAMENTO_APROVADO", estimated_delivery_at: null, delivered_at: null },
        // 1 aberta para t2
        { assigned_technician_id: "t2", status_code: "AGUARDANDO_APROVACAO", estimated_delivery_at: null, delivered_at: null },
        // 1 aberta sem técnico
        { assigned_technician_id: null, status_code: "ORCAMENTO_PENDENTE", estimated_delivery_at: null, delivered_at: null },
        // 1 entregue na semana ISO atual (30/11/2026 = mês anterior, mas dentro da semana ISO!)
        { assigned_technician_id: "t2", status_code: "FATURADO", estimated_delivery_at: null, delivered_at: "2026-11-30T15:00:00Z" },
        // 1 entregue em dezembro
        { assigned_technician_id: "t1", status_code: "FECHADO", estimated_delivery_at: null, delivered_at: "2026-12-02T15:00:00Z" },
      ];

      const result = computeTechLoad(rows, [tech1, tech2], now);
      // Média atribuídos = (5 + 1) / 2 = 3; limiar = 3 * 1.5 = 4.5 -> t1 (5 >= 5) sobrecarregado
      expect(result.totalOpen).toBe(7);
      expect(result.rows.reduce((sum, r) => sum + r.open, 0)).toBe(result.totalOpen);

      const rowT1 = result.rows.find((r) => r.technicianId === "t1");
      const rowT2 = result.rows.find((r) => r.technicianId === "t2");
      const rowNone = result.rows.find((r) => r.technicianId === null);

      expect(rowT1).toMatchObject({
        open: 5,
        late: 2,
        waitingPartOrApproval: 1,
        deliveredWeek: 1,
        deliveredMonth: 1,
        isOverloaded: true,
      });
      expect(rowT2).toMatchObject({
        open: 1,
        waitingPartOrApproval: 1,
        deliveredWeek: 1,
        deliveredMonth: 0,
        isOverloaded: false,
      });
      expect(rowNone).toMatchObject({
        name: "Sem técnico",
        open: 1,
        isOverloaded: false,
      });
    });

    it("classifica retiradas agendadas em overdue, today, tomorrow, upcoming e none", () => {
      const now = new Date("2026-12-06T15:00:00Z"); // 12:00 SP
      expect(
        classifyPickup({ pickup_scheduled_at: "2026-12-06T14:00:00Z", status_code: "AGUARDANDO_RETIRADA" }, now),
      ).toBe("overdue");
      expect(
        classifyPickup({ pickup_scheduled_at: "2026-12-06T18:00:00Z", status_code: "AGUARDANDO_RETIRADA" }, now),
      ).toBe("today");
      expect(
        classifyPickup({ pickup_scheduled_at: "2026-12-07T13:00:00Z", status_code: "AGUARDANDO_RETIRADA" }, now),
      ).toBe("tomorrow");
      expect(
        classifyPickup({ pickup_scheduled_at: "2026-12-09T13:00:00Z", status_code: "AGUARDANDO_RETIRADA" }, now),
      ).toBe("upcoming");
      expect(
        classifyPickup({ pickup_scheduled_at: "2026-12-06T18:00:00Z", status_code: "FECHADO" }, now),
      ).toBe("none");
    });

    it("mascara nome de cliente para modo TV preservando privacidade", () => {
      expect(maskCustomerName("Maria Silva")).toBe("Maria S.");
      expect(maskCustomerName("  João Pedro Almeida ")).toBe("João A.");
      expect(maskCustomerName("Carlos")).toBe("Carlos");
      expect(maskCustomerName("")).toBe("Cliente");
      expect(maskCustomerName(null)).toBe("Cliente");
    });

    it("constrói alertas ordenados por severidade, omite zeros e aplica plural em pt-BR", () => {
      const now = new Date("2026-12-06T15:00:00Z");

      expect(buildAlerts([], now)).toEqual([]);

      const alerts = buildAlerts(
        [
          // 1 atrasada + 1 sem prazo
          {
            status_code: "SERVICO_INICIADO",
            status_entered_at: "2026-12-04T15:00:00Z",
            approval_requested_at: null,
            ready_at: null,
            estimated_delivery_at: "2026-12-05T15:00:00Z",
          },
          // 2 vence hoje
          {
            status_code: "EM_ORCAMENTO",
            status_entered_at: "2026-12-05T15:00:00Z",
            approval_requested_at: null,
            ready_at: null,
            estimated_delivery_at: "2026-12-06T18:00:00Z",
          },
          {
            status_code: "EM_ORCAMENTO",
            status_entered_at: "2026-12-05T15:00:00Z",
            approval_requested_at: null,
            ready_at: null,
            estimated_delivery_at: "2026-12-06T20:00:00Z",
          },
          // 1 pronto há 31d (escala para red) e sem prazo
          {
            status_code: "AGUARDANDO_RETIRADA",
            status_entered_at: "2026-11-05T15:00:00Z",
            approval_requested_at: null,
            ready_at: "2026-11-05T15:00:00Z",
            estimated_delivery_at: null,
          },
          // 1 aguardando peça com prazo em 2 dias (amber)
          {
            status_code: "AGUARDANDO_PECA",
            status_entered_at: "2026-12-05T15:00:00Z",
            approval_requested_at: null,
            ready_at: null,
            estimated_delivery_at: "2026-12-08T15:00:00Z",
          },
          // 1 orçamento sem resposta há 72h
          {
            status_code: "AGUARDANDO_APROVACAO",
            status_entered_at: "2026-12-03T15:00:00Z",
            approval_requested_at: "2026-12-03T15:00:00Z",
            ready_at: null,
            estimated_delivery_at: null,
          },
          // fechada deve ser ignorada
          {
            status_code: "FECHADO",
            status_entered_at: "2026-12-01T15:00:00Z",
            approval_requested_at: null,
            ready_at: null,
            estimated_delivery_at: "2026-12-02T15:00:00Z",
          },
        ],
        now,
      );

      expect(alerts.map((a) => [a.id, a.severity, a.count])).toEqual([
        ["late", "red", 1],
        ["stale_pickup", "red", 1],
        ["awaiting_part_overdue", "amber", 1],
        ["due_today", "amber", 2],
        ["quote_pending", "amber", 1],
        ["no_deadline", "info", 2],
      ]);
      expect(alerts[0]?.text).toBe("1 O.S. atrasada");
      expect(alerts[1]?.text).toBe("1 aparelho pronto há mais de 7 dias");
      expect(alerts[3]?.text).toBe("2 O.S. vencem hoje");
      expect(alerts[4]?.text).toBe("1 orçamento sem resposta há +48h");
      expect(countCriticalAlerts(alerts)).toBe(6);
    });

    it("calcula pendências de triagem (sem técnico e sem prazo) ignorando O.S. encerradas", () => {
      const summary = computeTriageSummary([
        { assigned_technician_id: null, estimated_delivery_at: null, status_code: "ORCAMENTO_PENDENTE" },
        { assigned_technician_id: "t1", estimated_delivery_at: null, status_code: "EM_ORCAMENTO" },
        { assigned_technician_id: null, estimated_delivery_at: "2026-12-10T15:00:00Z", status_code: "SERVICO_INICIADO" },
        { assigned_technician_id: "t1", estimated_delivery_at: "2026-12-10T15:00:00Z", status_code: "SERVICO_INICIADO" },
        { assigned_technician_id: null, estimated_delivery_at: null, status_code: "FECHADO" },
        { assigned_technician_id: null, estimated_delivery_at: null, status_code: "CANCELADO" },
      ]);

      expect(summary).toEqual({
        totalOpen: 4,
        withoutTechnician: 2,
        withoutDeadline: 2,
        missingBoth: 1,
      });
    });

    it("seleciona O.S. travadas na bancada acima do limite e exclui aprovação/pronto/encerradas", () => {
      const now = new Date("2026-12-06T15:00:00Z");
      const result = selectStuckBenchOrders(
        [
          { id: "1", status_code: "EM_ORCAMENTO", status_entered_at: "2026-12-01T15:00:00Z", created_at: "2026-12-01T15:00:00Z" },
          { id: "2", status_code: "SERVICO_INICIADO", status_entered_at: "2026-12-03T15:00:00Z", created_at: "2026-12-01T15:00:00Z" },
          { id: "3", status_code: "SERVICO_INICIADO", status_entered_at: "2026-12-04T15:00:00Z", created_at: "2026-12-01T15:00:00Z" },
          { id: "4", status_code: "AGUARDANDO_APROVACAO", status_entered_at: "2026-11-25T15:00:00Z", created_at: "2026-11-25T15:00:00Z" },
          { id: "5", status_code: "AGUARDANDO_RETIRADA", status_entered_at: "2026-11-25T15:00:00Z", created_at: "2026-11-25T15:00:00Z" },
          { id: "6", status_code: "FECHADO", status_entered_at: "2026-11-20T15:00:00Z", created_at: "2026-11-20T15:00:00Z" },
        ],
        now,
        3,
      );

      expect(result.totalCount).toBe(2);
      expect(result.items.map((item) => [item.id, item.daysStuck, item.groupId])).toEqual([
        ["1", 5, "em_analise"],
        ["2", 3, "em_reparo"],
      ]);
    });

    it("seleciona O.S. prioritárias (garantia e reabertas) ordenadas da mais antiga para a mais recente", () => {
      const now = new Date("2026-12-06T15:00:00Z");
      const result = selectPriorityOrders(
        [
          { id: "g1", status_code: "GARANTIA", is_warranty: true, status_entered_at: "2026-12-04T15:00:00Z", created_at: "2026-12-04T15:00:00Z" },
          { id: "r1", status_code: "REABERTO", is_warranty: false, status_entered_at: "2026-12-01T15:00:00Z", created_at: "2026-12-01T15:00:00Z" },
          { id: "g2", status_code: "SERVICO_INICIADO", is_warranty: true, status_entered_at: "2026-12-05T15:00:00Z", created_at: "2026-12-05T15:00:00Z" },
          { id: "n1", status_code: "SERVICO_INICIADO", is_warranty: false, status_entered_at: "2026-12-01T15:00:00Z", created_at: "2026-12-01T15:00:00Z" },
          { id: "c1", status_code: "FECHADO", is_warranty: true, status_entered_at: "2026-11-20T15:00:00Z", created_at: "2026-11-20T15:00:00Z" },
        ],
        now,
      );

      expect(result.totalCount).toBe(3);
      expect(result.warrantyCount).toBe(2);
      expect(result.reopenedCount).toBe(1);
      expect(result.items.map((item) => [item.id, item.kind, item.daysInStage])).toEqual([
        ["r1", "reopened", 5],
        ["g1", "warranty", 2],
        ["g2", "warranty", 1],
      ]);
    });
  });
});

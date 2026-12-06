import { describe, expect, it } from "vitest";
import { MH_BRAND } from "./brand";
import { buildWhatsAppUrl, contactPhone, normalizeBrPhone } from "./whatsapp";
import { delayed, pickupReminder, quoteReminder, ready } from "./whatsapp-templates";

describe("whatsapp", () => {
  describe("normalizeBrPhone", () => {
    it("normaliza celulares e fixos brasileiros adicionando DDI 55", () => {
      expect(normalizeBrPhone("(11) 99999-8888")).toBe("5511999998888");
      expect(normalizeBrPhone("11 3333-4444")).toBe("551133334444");
      expect(normalizeBrPhone("011 98765-4321")).toBe("5511987654321");
      expect(normalizeBrPhone("(55) 99999-8888")).toBe("5555999998888");
      expect(normalizeBrPhone("55 3222-1100")).toBe("555532221100");
    });

    it("mantém DDI 55 existente e remove zero após o código do país", () => {
      expect(normalizeBrPhone("+55 (11) 99999-8888")).toBe("5511999998888");
      expect(normalizeBrPhone("551133334444")).toBe("551133334444");
      expect(normalizeBrPhone("+55 (011) 99999-8888")).toBe("5511999998888");
    });

    it("retorna null para números vazios, curtos, longos ou inválidos", () => {
      expect(normalizeBrPhone(null)).toBeNull();
      expect(normalizeBrPhone(undefined)).toBeNull();
      expect(normalizeBrPhone("")).toBeNull();
      expect(normalizeBrPhone("999998888")).toBeNull();
      expect(normalizeBrPhone("551199999888899")).toBeNull();
      expect(normalizeBrPhone("00 99999-8888")).toBeNull();
      expect(normalizeBrPhone("abc")).toBeNull();
    });
  });

  describe("buildWhatsAppUrl e contactPhone", () => {
    it("monta URL wa.me com ou sem texto codificado", () => {
      expect(buildWhatsAppUrl("(11) 99999-8888")).toBe("https://wa.me/5511999998888");
      expect(buildWhatsAppUrl("(11) 99999-8888", "Olá mundo!")).toBe(
        "https://wa.me/5511999998888?text=Ol%C3%A1%20mundo!",
      );
      expect(buildWhatsAppUrl("123", "Olá")).toBeNull();
    });

    it("prioriza whatsapp e faz fallback para phone", () => {
      expect(contactPhone({ whatsapp: "11999998888", phone: "1133334444" })).toBe(
        "5511999998888",
      );
      expect(contactPhone({ whatsapp: null, phone: "(11) 3333-4444" })).toBe("551133334444");
      expect(contactPhone({ whatsapp: "invalido", phone: "(11) 3333-4444" })).toBe(
        "551133334444",
      );
      expect(contactPhone({ whatsapp: null, phone: null })).toBeNull();
    });
  });

  describe("whatsapp-templates", () => {
    it("gera mensagens assinadas com MH_BRAND.name e trackingUrl opcional", () => {
      const msgReady = ready({
        customerName: "Maria Silva",
        orderNumber: "OS-00000123",
        equipmentName: "iPhone 13",
        trackingUrl: "https://mh.app/os/123",
      });
      expect(msgReady).toContain("Olá, Maria!");
      expect(msgReady).toContain("OS-00000123");
      expect(msgReady).toContain("iPhone 13");
      expect(msgReady).toContain("https://mh.app/os/123");
      expect(msgReady.endsWith("https://mh.app/os/123")).toBe(true);
      expect(msgReady).toContain(MH_BRAND.name);

      const msgDelayed = delayed({ orderNumber: "OS-00000124" });
      expect(msgDelayed).toContain("OS-00000124");
      expect(msgDelayed).not.toContain("Acompanhe sua O.S.");
      expect(msgDelayed).toContain(MH_BRAND.name);

      const msgQuote = quoteReminder({
        orderNumber: "OS-00000125",
        totalFormatted: "R$ 350,00",
        trackingUrl: "https://mh.app/os/125",
      });
      expect(msgQuote).toContain("aprovação");
      expect(msgQuote).toContain("R$ 350,00");
      expect(msgQuote.endsWith("https://mh.app/os/125")).toBe(true);
      expect(msgQuote).toContain(MH_BRAND.name);

      const friendly = pickupReminder({
        orderNumber: "OS-1",
        tone: "friendly",
        daysWaiting: 8,
      });
      const firm = pickupReminder({
        orderNumber: "OS-1",
        tone: "firm",
        daysWaiting: 16,
      });
      const final = pickupReminder({
        orderNumber: "OS-1",
        tone: "final",
        daysWaiting: 32,
      });

      expect(friendly).toContain("8 dias");
      expect(firm).toContain("16 dias");
      expect(final).toContain("32 dias");
      expect(final).toContain(MH_BRAND.abandonPolicy);
      expect(final).toContain(MH_BRAND.name);
    });
  });
});

import { describe, expect, it } from "vitest";
import {
  extractTrackingToken,
  extractTrackingTokenFromInput,
  stepFromStatus,
  trackingUrl,
} from "./tracking";

describe("tracking helpers", () => {
  it("gera URL pública de acompanhamento a partir do token", () => {
    expect(trackingUrl(null)).toBeNull();
    expect(trackingUrl("")).toBeNull();
    expect(trackingUrl("abc123def4567890", "https://mh.com.br/")).toBe(
      "https://mh.com.br/acompanhar/abc123def4567890",
    );
  });

  it("sempre usa a origem pública da MH configurada, mesmo quando chamada do painel", () => {
    const prevMhPublic = process.env.NEXT_PUBLIC_MH_SITE_URL;
    const prevSiteUrl = process.env.NEXT_PUBLIC_SITE_URL;
    try {
      process.env.NEXT_PUBLIC_MH_SITE_URL = "https://mhcelulares.com.br";
      process.env.NEXT_PUBLIC_SITE_URL = "https://app.mhcelulares.com.br";
      expect(trackingUrl("21180fd7fab84cb69dd9bc8f2dfb6daa")).toBe(
        "https://mhcelulares.com.br/acompanhar/21180fd7fab84cb69dd9bc8f2dfb6daa",
      );
    } finally {
      if (prevMhPublic === undefined) delete process.env.NEXT_PUBLIC_MH_SITE_URL;
      else process.env.NEXT_PUBLIC_MH_SITE_URL = prevMhPublic;
      if (prevSiteUrl === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
      else process.env.NEXT_PUBLIC_SITE_URL = prevSiteUrl;
    }
  });

  it("extrai o token ignorando sufixo de assinatura ou pontuação colada na URL", () => {
    expect(extractTrackingToken("21180fd7fab84cb69dd9bc8f2dfb6daa")).toBe(
      "21180fd7fab84cb69dd9bc8f2dfb6daa",
    );
    expect(
      extractTrackingToken(
        "21180fd7fab84cb69dd9bc8f2dfb6daa%20%E2%80%94%20MH%20Inform%C3%A1tica",
      ),
    ).toBe("21180fd7fab84cb69dd9bc8f2dfb6daa");
    expect(extractTrackingToken("21180fd7fab84cb69dd9bc8f2dfb6daa.")).toBe(
      "21180fd7fab84cb69dd9bc8f2dfb6daa",
    );
    expect(extractTrackingToken("curto")).toBeNull();
    expect(extractTrackingToken("21180fd7fab84cb69dd9bc8f2dfb6daaz")).toBeNull();
    expect(extractTrackingToken("")).toBeNull();
  });

  it("extrai token apenas de códigos válidos ou rotas conhecidas /acompanhar/<token>", () => {
    const token = "21180fd7fab84cb69dd9bc8f2dfb6daa";
    expect(extractTrackingTokenFromInput(token)).toBe(token);
    expect(extractTrackingTokenFromInput(`  https://mhcelulares.com.br/acompanhar/${token}  `)).toBe(token);
    expect(extractTrackingTokenFromInput(`https://app.mhcelulares.com.br/acompanhar/${token}?origem=wa#topo`)).toBe(
      token,
    );
    expect(extractTrackingTokenFromInput(`mhcelulares.com.br/acompanhar/${token}`)).toBe(token);
    expect(extractTrackingTokenFromInput(`/acompanhar/${token}`)).toBe(token);
    expect(extractTrackingTokenFromInput(`acompanhar/${token}/`)).toBe(token);

    // Reject unknown routes, extra segments, unsafe protocols, and invalid tokens
    expect(extractTrackingTokenFromInput(`https://connectpood.com.br/pedido/${token}`)).toBeNull();
    expect(extractTrackingTokenFromInput(`https://mhcelulares.com.br/loja/${token}`)).toBeNull();
    expect(extractTrackingTokenFromInput(`https://mhcelulares.com.br/acompanhar/${token}/extra`)).toBeNull();
    expect(extractTrackingTokenFromInput(`javascript:alert('${token}')`)).toBeNull();
    expect(extractTrackingTokenFromInput("https://mhcelulares.com.br/acompanhar/curto")).toBeNull();
    expect(extractTrackingTokenFromInput("")).toBeNull();
  });

  it("mapeia status para etapa pública do funil", () => {
    expect(stepFromStatus("ORCAMENTO_PENDENTE")).toMatchObject({
      id: "recebido",
      stepIndex: 0,
      isCancelled: false,
    });
    expect(stepFromStatus("SERVICO_INICIADO")).toMatchObject({
      id: "em_reparo",
      stepIndex: 4,
      isCancelled: false,
    });
    expect(stepFromStatus("AGUARDANDO_RETIRADA")).toMatchObject({
      id: "pronto",
      stepIndex: 5,
      isCancelled: false,
    });
    expect(stepFromStatus("CANCELADO")).toMatchObject({
      id: "cancelado",
      isCancelled: true,
    });
  });
});

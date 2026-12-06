import { describe, expect, it } from "vitest";
import { extractTrackingToken, stepFromStatus, trackingUrl } from "./tracking";

describe("tracking helpers", () => {
  it("gera URL pública de acompanhamento a partir do token", () => {
    expect(trackingUrl(null)).toBeNull();
    expect(trackingUrl("")).toBeNull();
    expect(trackingUrl("abc123def4567890", "https://mh.com.br/")).toBe(
      "https://mh.com.br/acompanhar/abc123def4567890",
    );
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

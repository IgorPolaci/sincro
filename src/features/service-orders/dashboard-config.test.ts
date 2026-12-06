import { describe, expect, it } from "vitest";
import {
  classifyDefect,
  groupOfStatus,
  isCancelledStatus,
  isDeliveredStatus,
  isOpenStatus,
  isReadyStatus,
  matchesFunnelGroup,
} from "./dashboard-config";

describe("dashboard-config", () => {
  it("mapeia todos os status padrão para seus grupos do funil", () => {
    expect(groupOfStatus("ORCAMENTO_PENDENTE")?.id).toBe("recebido");
    expect(groupOfStatus("EM_ORCAMENTO")?.id).toBe("em_analise");
    expect(groupOfStatus("AGUARDANDO_APROVACAO")?.id).toBe("aguardando_aprovacao");
    expect(groupOfStatus("AGUARDANDO_PECA")?.id).toBe("aguardando_peca");
    expect(groupOfStatus("ORCAMENTO_APROVADO")?.id).toBe("em_reparo");
    expect(groupOfStatus("SERVICO_INICIADO")?.id).toBe("em_reparo");
    expect(groupOfStatus("REABERTO")?.id).toBe("em_reparo");
    expect(groupOfStatus("GARANTIA")?.id).toBe("em_reparo");
    expect(groupOfStatus("AGUARDANDO_RETIRADA")?.id).toBe("pronto");
    expect(groupOfStatus("FATURADO")?.id).toBe("entregue");
    expect(groupOfStatus("FECHADO")?.id).toBe("entregue");
  });

  it("mapeia status CUSTOM_* para outros e exclui CANCELADO/ESTORNADO do funil", () => {
    expect(groupOfStatus("CUSTOM_BANCADA_EXTERNA")?.id).toBe("outros");
    expect(groupOfStatus("CANCELADO")).toBeNull();
    expect(groupOfStatus("ESTORNADO")).toBeNull();
    expect(groupOfStatus("")).toBeNull();
    expect(groupOfStatus(null)).toBeNull();
  });

  it("identifica corretamente status abertos, entregues e cancelados", () => {
    expect(isOpenStatus("ORCAMENTO_PENDENTE")).toBe(true);
    expect(isOpenStatus("AGUARDANDO_RETIRADA")).toBe(true);
    expect(isOpenStatus("CUSTOM_TERCEIRIZADO")).toBe(true);
    expect(isOpenStatus("FATURADO")).toBe(false);
    expect(isOpenStatus("FECHADO")).toBe(false);
    expect(isOpenStatus("CANCELADO")).toBe(false);
    expect(isOpenStatus("ESTORNADO")).toBe(false);
    expect(isOpenStatus(null)).toBe(false);

    expect(isDeliveredStatus("FATURADO")).toBe(true);
    expect(isDeliveredStatus("FECHADO")).toBe(true);
    expect(isDeliveredStatus("AGUARDANDO_RETIRADA")).toBe(false);

    expect(isCancelledStatus("CANCELADO")).toBe(true);
    expect(isCancelledStatus("ESTORNADO")).toBe(true);
    expect(isCancelledStatus("FECHADO")).toBe(false);

    expect(isReadyStatus("AGUARDANDO_RETIRADA")).toBe(true);
    expect(isReadyStatus("SERVICO_INICIADO")).toBe(false);
  });

  it("verifica correspondência de grupo e classifica defeitos", () => {
    expect(matchesFunnelGroup("SERVICO_INICIADO", "em_reparo")).toBe(true);
    expect(matchesFunnelGroup("CUSTOM_ESPECIAL", "outros")).toBe(true);
    expect(matchesFunnelGroup("CANCELADO", "outros")).toBe(false);

    expect(classifyDefect("Tela trincada e touch falhando").id).toBe("tela");
    expect(classifyDefect("Bateria estufada descarregando rápido").id).toBe("bateria");
    expect(classifyDefect("Caiu na água e oxidou").id).toBe("oxidacao");
    expect(classifyDefect("Revisão preventiva sem detalhes").id).toBe("outros");
  });
});

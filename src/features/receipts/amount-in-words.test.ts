import { describe, expect, it } from "vitest";
import { amountCentsToWordsPtBr, amountToWordsPtBr } from "./amount-in-words";

describe("amount-in-words", () => {
  it("handles zero and single real/centavo", () => {
    expect(amountCentsToWordsPtBr(0)).toBe("zero reais");
    expect(amountCentsToWordsPtBr(-50)).toBe("zero reais");
    expect(amountCentsToWordsPtBr(100)).toBe("um real");
    expect(amountCentsToWordsPtBr(1)).toBe("um centavo");
    expect(amountCentsToWordsPtBr(101)).toBe("um real e um centavo");
    expect(amountCentsToWordsPtBr(50)).toBe("cinquenta centavos");
  });

  it("handles receipt model and thousands", () => {
    expect(amountCentsToWordsPtBr(65000)).toBe("seiscentos e cinquenta reais");
    expect(amountCentsToWordsPtBr(100000)).toBe("mil reais");
    expect(amountCentsToWordsPtBr(100100)).toBe("mil e um reais");
    expect(amountCentsToWordsPtBr(110000)).toBe("mil e cem reais");
    expect(amountCentsToWordsPtBr(125050)).toBe("mil duzentos e cinquenta reais e cinquenta centavos");
  });

  it("handles millions and billions", () => {
    expect(amountCentsToWordsPtBr(100_000_000)).toBe("um milhão de reais");
    expect(amountCentsToWordsPtBr(200_000_000)).toBe("dois milhões de reais");
    expect(amountCentsToWordsPtBr(100_000_100)).toBe("um milhão e um reais");
    expect(amountCentsToWordsPtBr(100_000_000_000)).toBe("um bilhão de reais");
    expect(amountToWordsPtBr(650)).toBe("seiscentos e cinquenta reais");
  });
});

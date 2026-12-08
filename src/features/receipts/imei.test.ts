import { describe, expect, it } from "vitest";
import { formatImei, maskImei, normalizeImei, validateImeiLuhn } from "./imei";

describe("imei helpers", () => {
  it("normalizes scanned/formatted IMEI to 15 digits", () => {
    expect(normalizeImei("35-693803-564380-9")).toBe("356938035643809");
    expect(formatImei(" 356938035643809 ")).toBe("356938035643809");
  });

  it("validates Luhn check digit on 15-digit IMEIs", () => {
    expect(validateImeiLuhn("490154203237518")).toBe(true);
    expect(validateImeiLuhn("356938035643809")).toBe(true);
    expect(validateImeiLuhn("490154203237519")).toBe(false);
    expect(validateImeiLuhn("49015420323751")).toBe(false);
    expect(validateImeiLuhn("4901542032375180")).toBe(false);
  });

  it("masks IMEI for lists and logs", () => {
    expect(maskImei("490154203237518")).toBe("490154******518");
    expect(maskImei("")).toBe("");
  });
});

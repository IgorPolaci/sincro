import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { decryptPayload, encryptPayload } from "./business-unit-handoff";

const previousKey = process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY;

afterEach(() => {
  if (previousKey === undefined) delete process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY;
  else process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY = previousKey;
});

describe("business unit handoff encryption", () => {
  it("round trips a valid session with a short opaque refresh token", async () => {
    process.env.NEXT_SERVER_ACTIONS_ENCRYPTION_KEY = btoa("12345678901234567890123456789012");
    const payload = {
      accessToken: "access-token-with-more-than-twenty-characters",
      refreshToken: "short-token",
      businessUnitId: "7a529672-343f-4f22-b1ba-619be13978ee",
      destination: "DELIVERY" as const,
    };

    expect(await decryptPayload(await encryptPayload(payload))).toEqual(payload);
  });
});

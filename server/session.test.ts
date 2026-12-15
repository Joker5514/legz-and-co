import { beforeAll, describe, expect, it } from "vitest";
import { SESSION_TTL_MS } from "../shared/const";

// Test-only signing key (not a real credential). Set before sdk/env load.
process.env.JWT_SECRET = "unit-only-Q7mZ2xK9pL4vB8nR1tY6wC3sD5fG0hJ";
let sdk: typeof import("./_core/sdk").sdk;
beforeAll(async () => { sdk = (await import("./_core/sdk")).sdk; });

const payload = { openId: "u-1", appId: "app", name: "Tester" };

describe("session lifetime (M4 rollout)", () => {
  it("accepts a session issued with the 30-day TTL", async () => {
    const token = await sdk.signSession(payload);
    expect(await sdk.verifySession(token)).toEqual(payload);
  });
  it("rejects a legacy session whose expiry is beyond the 30-day policy", async () => {
    const legacy = await sdk.signSession(payload, { expiresInMs: 365 * 24 * 60 * 60 * 1000 });
    expect(await sdk.verifySession(legacy)).toBeNull();
  });
  it("still accepts a session at exactly the TTL", async () => {
    const token = await sdk.signSession(payload, { expiresInMs: SESSION_TTL_MS });
    expect(await sdk.verifySession(token)).not.toBeNull();
  });
});

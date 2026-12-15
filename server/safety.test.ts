import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./opsStore";
import { chatRateLimited, resetRateLimitsForTests } from "./routers/ops";
import { parseDailyLimit } from "./routers/designGeneration";
import { computeTotals, shippingPolicyText, FREE_SHIPPING_THRESHOLD_CENTS } from "./pricing";
import { DEFAULT_KB } from "./customerService";

describe("AI safety defaults (H5)", () => {
  it("starts every channel in DRAFT", () => {
    for (const [channel, mode] of Object.entries(DEFAULT_SETTINGS.modes)) {
      expect({ channel, mode }).toEqual({ channel, mode: "draft" });
    }
    expect(DEFAULT_SETTINGS.modes.website).toBe("draft");
    expect(DEFAULT_SETTINGS.modes.phone).toBe("draft");
  });
});

describe("public chat rate limits (M1)", () => {
  it("throttles one IP even when it rotates session ids", () => {
    resetRateLimitsForTests();
    let throttled = 0;
    for (let i = 0; i < 70; i++) if (chatRateLimited("203.0.113.9", "session-" + i)) throttled++;
    expect(throttled).toBeGreaterThan(0);
    expect(chatRateLimited("198.51.100.1", "other-session")).toBe(false);
    resetRateLimitsForTests();
  });
});

describe("AI design quota (M2)", () => {
  it("never disables the cap on a bad env value", () => {
    expect(parseDailyLimit(undefined)).toBe(20);
    expect(parseDailyLimit("abc")).toBe(20);
    expect(parseDailyLimit("0")).toBe(0); // 0 = AI generation switched off (stricter: was silently 20)
    expect(parseDailyLimit("")).toBe(20);
    expect(parseDailyLimit("-5")).toBe(20);
    expect(parseDailyLimit("50")).toBe(50);
  });
});

describe("shipping policy text matches pricing (M7)", () => {
  it("says free shipping only above the threshold, like computeTotals", () => {
    const at = computeTotals([{ productId: 1, quantity: 1, unitCents: FREE_SHIPPING_THRESHOLD_CENTS, totalCents: FREE_SHIPPING_THRESHOLD_CENTS, name: "x" }]);
    expect(at.shippingCents).toBeGreaterThan(0); // exactly $100 is NOT free
    expect(shippingPolicyText()).toContain("free on orders over $100");
    const kb = DEFAULT_KB.find((e) => e.slug === "shipping")!;
    expect(kb.body).toContain(shippingPolicyText());
    expect(kb.body).not.toContain("$100 or more");
  });
});

import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, validateSavedSettings, upgradeSettings } from "./opsStore";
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
  it("falls back to 20 on a bad env value, and treats 0 as a deliberate off switch", () => {
    expect(parseDailyLimit(undefined)).toBe(20);
    expect(parseDailyLimit("abc")).toBe(20);
    expect(parseDailyLimit("0")).toBe(0); // 0 = AI generation switched off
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

describe("persisted settings validation (H9 follow-up)", () => {
  it("rejects mistyped values instead of letting a truthy string enable AI or payments", () => {
    expect(() => validateSavedSettings({ aiEnabled: "false" })).toThrow(/aiEnabled/);
    expect(() => validateSavedSettings({ paymentsKillSwitch: "true" })).toThrow(/paymentsKillSwitch/);
    expect(() => validateSavedSettings([])).toThrow();
    expect(() => validateSavedSettings({ modes: { website: "yes" } })).toThrow(/modes.website/);
    expect(() => validateSavedSettings({ modes: [] })).toThrow(/modes/);
  });
  it("accepts well-typed settings and downgrades legacy AUTO defaults", () => {
    const ok = validateSavedSettings({ aiEnabled: true, modes: { website: "auto" } });
    expect(upgradeSettings(ok).modes.website).toBe("draft");
    expect(upgradeSettings({ ...ok, settingsVersion: 2 }).modes.website).toBe("auto");
  });
});

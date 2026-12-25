import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, validateSavedSettings, upgradeSettings } from "./opsStore";
import { chatRateLimited, resetRateLimitsForTests } from "./routers/ops";
import { parseDailyLimit } from "./routers/designGeneration";
import { computeTotals, shippingPolicyText } from "./pricing";
import { confirmedSettings } from "./test/testSettings";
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

describe("fulfillment policy text matches settings pricing (M7)", () => {
  it("quotes the owner fee/threshold/tax that computeTotals charges", () => {
    const settings = confirmedSettings();
    const at = computeTotals(
      [{ productId: 1, quantity: 1, unitCents: 7500, totalCents: 7500, name: "x" }],
      settings, "shipping",
    );
    expect(at.fulfillmentCents).toBe(0); // free at the owner threshold
    const text = shippingPolicyText(settings);
    expect(text).toContain("Shipping is $7, free on orders of $75 or more");
    expect(text).toContain("Local delivery is $5 in Mobile and Saraland");
    expect(text).toContain("Pickup is free at Mobile pickup counter");
    expect(text).toContain("9.25%");
    const kb = DEFAULT_KB.find((e) => e.slug === "shipping")!;
    // Static KB invents no fees; opsStore.getKb injects this settings text.
    expect(kb.body).not.toMatch(/\$\d/);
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

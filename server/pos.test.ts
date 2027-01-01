import { describe, expect, it } from "vitest";
import { computePosTotals, posMethodStatuses, validateCustomLine } from "./pos";
import { can } from "@shared/roles";

const confirmed = { storeRulesConfirmed: true, taxRateBps: 1000 }; // 10%
const unconfirmed = { storeRulesConfirmed: false, taxRateBps: null };

describe("POS custom lines", () => {
  it("prices a custom amount line", () => {
    expect(validateCustomLine({ customName: "Deposit", customUnitCents: 2500, quantity: 2 }))
      .toMatchObject({ productId: null, name: "Deposit", totalCents: 5000 });
  });
  it("rejects blank name, zero/huge amount, bad quantity", () => {
    expect(() => validateCustomLine({ customName: " ", customUnitCents: 100, quantity: 1 })).toThrow();
    expect(() => validateCustomLine({ customName: "x", customUnitCents: 0, quantity: 1 })).toThrow();
    expect(() => validateCustomLine({ customName: "x", customUnitCents: 2_000_000, quantity: 1 })).toThrow();
    expect(() => validateCustomLine({ customName: "x", customUnitCents: 100, quantity: 0 })).toThrow();
  });
});

describe("POS totals", () => {
  const lines = [validateCustomLine({ customName: "Tee", customUnitCents: 1100, quantity: 2 })];
  it("adds confirmed tax, no fulfillment fee", () => {
    expect(computePosTotals(lines, confirmed)).toEqual({
      subtotalCents: 2200, taxCents: 220, totalCents: 2420, taxRateBps: 1000,
    });
  });
  it("blocks real sales when tax rules are unconfirmed", () => {
    expect(() => computePosTotals(lines, unconfirmed)).toThrow(/store rules confirmed/);
  });
  it("demo quote may proceed with zero tax when explicitly allowed", () => {
    expect(computePosTotals(lines, unconfirmed, { allowUnconfirmedTax: true }).totalCents).toBe(2200);
  });
  it("rejects empty sale", () => {
    expect(() => computePosTotals([], confirmed)).toThrow();
  });
});

describe("POS method availability", () => {
  it("demo: only cash available, card methods say why", () => {
    const { mode, methods } = posMethodStatuses({}, false);
    expect(mode).toBe("demo");
    expect(methods.find((m) => m.method === "cash")?.available).toBe(true);
    for (const m of methods.filter((x) => x.method !== "cash")) {
      expect(m.available).toBe(false);
      expect(m.reason).toMatch(/demo/i);
    }
  });

  const squareEnv = {
    PAYMENT_MODE: "square",
    SQUARE_ACCESS_TOKEN: "test-token",
    SQUARE_LOCATION_ID: "LOC1",
    SQUARE_WEBHOOK_SIGNATURE_KEY: "key",
    SQUARE_WEBHOOK_NOTIFICATION_URL: "https://example.com/api/webhooks/square",
    SQUARE_ENVIRONMENT: "sandbox",
  } as NodeJS.ProcessEnv;

  it("square without terminal: terminal unavailable, link available", () => {
    const { mode, methods, terminalDeviceConfigured } = posMethodStatuses(squareEnv, false);
    expect(mode).toBe("square");
    expect(terminalDeviceConfigured).toBe(false);
    expect(methods.find((m) => m.method === "terminal")).toMatchObject({ available: false });
    expect(methods.find((m) => m.method === "payment_link")?.available).toBe(true);
  });

  it("square with terminal device: terminal available", () => {
    const { methods } = posMethodStatuses(
      { ...squareEnv, SQUARE_TERMINAL_DEVICE_ID: "dev_1" }, false,
    );
    expect(methods.find((m) => m.method === "terminal")?.available).toBe(true);
  });

  it("payments paused: card methods off, cash still recordable", () => {
    const { methods } = posMethodStatuses(
      { ...squareEnv, SQUARE_TERMINAL_DEVICE_ID: "dev_1" }, true,
    );
    expect(methods.find((m) => m.method === "cash")?.available).toBe(true);
    expect(methods.find((m) => m.method === "terminal")?.available).toBe(false);
    expect(methods.find((m) => m.method === "tap_to_pay")?.reason).toMatch(/paused/i);
  });
});

describe("POS roles", () => {
  it("owner + developer can sell; device pairing is developer-only", () => {
    expect(can("management_admin", "pos.sell")).toBe(true);
    expect(can("super_admin", "pos.sell")).toBe(true);
    expect(can("user", "pos.sell")).toBe(false);
    expect(can("management_admin", "pos.devices")).toBe(false);
    expect(can("super_admin", "pos.devices")).toBe(true);
  });
});

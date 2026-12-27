import { describe, expect, it } from "vitest";
import {
  parseMoneyGatePause,
  paymentReadinessProblems,
  squareIdentityProblems,
} from "./moneyGates";
import { isOutstandingPaymentLinkOrder, paymentLinkTtlHours } from "./payments";

const liveEnv = {
  NODE_ENV: "production",
  PAYMENT_MODE: "square",
  SQUARE_ENVIRONMENT: "production",
  SQUARE_ACCESS_TOKEN: "tok",
  SQUARE_LOCATION_ID: "loc1",
  SQUARE_MERCHANT_ID: "merchant1",
  SQUARE_WEBHOOK_SIGNATURE_KEY: "sig",
  SQUARE_WEBHOOK_NOTIFICATION_URL: "https://shop.example.com/api/webhooks/square",
} as NodeJS.ProcessEnv;

describe("publish payment readiness (audit High 1)", () => {
  it("blocks demo and sandbox publish on a production host", () => {
    expect(paymentReadinessProblems({ ...liveEnv, PAYMENT_MODE: "demo" }).join(" "))
      .toContain("PAYMENT_MODE must be square");
    expect(paymentReadinessProblems({ ...liveEnv, SQUARE_ENVIRONMENT: "sandbox" }).join(" "))
      .toContain("SQUARE_ENVIRONMENT must be production");
    expect(paymentReadinessProblems({ NODE_ENV: "production" } as NodeJS.ProcessEnv).length)
      .toBeGreaterThan(0);
  });

  it("requires merchant identity and the complete Square set", () => {
    const { SQUARE_MERCHANT_ID: _m, ...noMerchant } = liveEnv as any;
    expect(paymentReadinessProblems(noMerchant).join(" ")).toContain("SQUARE_MERCHANT_ID");
    const { SQUARE_WEBHOOK_SIGNATURE_KEY: _k, ...noWebhook } = liveEnv as any;
    expect(paymentReadinessProblems(noWebhook).join(" ")).toContain("SQUARE_WEBHOOK_SIGNATURE_KEY");
  });

  it("passes real production Square and allows local dev demo", () => {
    expect(paymentReadinessProblems(liveEnv)).toEqual([]);
    expect(paymentReadinessProblems({ NODE_ENV: "development", PAYMENT_MODE: "demo" } as NodeJS.ProcessEnv))
      .toEqual([]);
    expect(paymentReadinessProblems({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toEqual([]);
  });
});

describe("env vs OAuth identity (audit High 2)", () => {
  it("flags merchant and location mismatch", () => {
    const problems = squareIdentityProblems({
      env: liveEnv,
      connection: { merchantId: "other", locationId: "loc2" },
      oauthConfigured: true,
    }).join(" ");
    expect(problems).toContain("does not match SQUARE_MERCHANT_ID");
    expect(problems).toContain("does not match SQUARE_LOCATION_ID");
  });

  it("passes an exact match and requires connection in production when OAuth is configured", () => {
    expect(squareIdentityProblems({
      env: liveEnv,
      connection: { merchantId: "merchant1", locationId: "loc1" },
      oauthConfigured: true,
    })).toEqual([]);
    expect(squareIdentityProblems({ env: liveEnv, connection: null, oauthConfigured: true }).join(" "))
      .toContain("Square is not connected");
    expect(squareIdentityProblems({
      env: liveEnv,
      connection: { merchantId: "merchant1", locationId: null },
      oauthConfigured: true,
    }).join(" ")).toContain("Choose the Square location");
  });

  it("does not invent a mismatch when neither side claims identity (dev)", () => {
    expect(squareIdentityProblems({
      env: { NODE_ENV: "development" } as NodeJS.ProcessEnv,
      connection: null,
      oauthConfigured: false,
    })).toEqual([]);
  });

  it("parses disconnect pause state fail-closed on shape", () => {
    expect(parseMoneyGatePause({ paused: true, reason: "square_disconnected", at: "x" }).paused).toBe(true);
    expect(parseMoneyGatePause(null).paused).toBe(false);
    expect(parseMoneyGatePause("yes").paused).toBe(false);
  });
});

describe("payment link expiry selection (audit High 3)", () => {
  const order = {
    id: 1, status: "pending", paymentStatus: "awaiting_payment",
    squarePaymentLinkId: "pl_1", squareCheckoutUrl: "https://square.link/u/x",
    updatedAt: new Date("2026-12-20T00:00:00Z"),
  };
  it("only pending payable orders with a handed-out URL are outstanding", () => {
    expect(isOutstandingPaymentLinkOrder(order)).toBe(true);
    expect(isOutstandingPaymentLinkOrder({ ...order, paymentStatus: "paid" })).toBe(false);
    expect(isOutstandingPaymentLinkOrder({ ...order, status: "cancelled" })).toBe(false);
    expect(isOutstandingPaymentLinkOrder({ ...order, squareCheckoutUrl: null })).toBe(false);
    expect(isOutstandingPaymentLinkOrder({ ...order, squarePaymentLinkId: null })).toBe(false);
  });
  it("stale selection respects the cutoff", () => {
    expect(isOutstandingPaymentLinkOrder(order, { staleBefore: new Date("2026-12-23T00:00:00Z") })).toBe(true);
    expect(isOutstandingPaymentLinkOrder(order, { staleBefore: new Date("2026-12-21T00:00:00Z") })).toBe(true);
    expect(isOutstandingPaymentLinkOrder(order, { staleBefore: new Date("2026-12-19T00:00:00Z") })).toBe(false);
  });
  it("TTL defaults to 72h and clamps", () => {
    expect(paymentLinkTtlHours({} as NodeJS.ProcessEnv)).toBe(72);
    expect(paymentLinkTtlHours({ SQUARE_PAYMENT_LINK_TTL_HOURS: "24" } as NodeJS.ProcessEnv)).toBe(24);
    expect(paymentLinkTtlHours({ SQUARE_PAYMENT_LINK_TTL_HOURS: "99999" } as NodeJS.ProcessEnv)).toBe(720);
    expect(paymentLinkTtlHours({ SQUARE_PAYMENT_LINK_TTL_HOURS: "junk" } as NodeJS.ProcessEnv)).toBe(72);
  });
});

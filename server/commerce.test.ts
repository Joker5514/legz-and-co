import { describe, expect, it } from "vitest";
import { createHmac } from "crypto";
import {
  toCents,
  formatCents,
  computeTotals,
  assertOwnership,
  resolvePaymentMode,
  validateSquareConfig,
} from "./pricing";
import { verifySquareSignature, createSquarePaymentLink, deleteSquarePaymentLink } from "./square";
import { confirmedSettings } from "./test/testSettings";
import { DEFAULT_STORE_SETTINGS } from "./storeSettings";

const completeSquareEnv = {
  PAYMENT_MODE: "square",
  SQUARE_ACCESS_TOKEN: "tok",
  SQUARE_LOCATION_ID: "loc_1",
  SQUARE_WEBHOOK_SIGNATURE_KEY: "sig-key",
  SQUARE_WEBHOOK_NOTIFICATION_URL: "https://legz.example/api/webhooks/square",
  SQUARE_ENVIRONMENT: "sandbox",
} as NodeJS.ProcessEnv;

describe("server pricing", () => {
  it("converts decimal dollars to integer cents", () => {
    expect(toCents("19.99")).toBe(1999);
    expect(toCents(0)).toBe(0);
    expect(toCents(null)).toBe(0);
    expect(formatCents(1999)).toBe("19.99");
  });

  it("computes subtotal/fee/tax/total from owner-confirmed settings", () => {
    const totals = computeTotals(
      [{ productId: 1, quantity: 2, unitCents: 2500, totalCents: 5000, name: "Tee" }],
      confirmedSettings(),
      "shipping",
    );
    expect(totals.subtotalCents).toBe(5000);
    expect(totals.fulfillmentCents).toBe(700); // owner shipping fee, not hard-coded $10
    expect(totals.shippingCents).toBe(700);
    expect(totals.taxCents).toBe(463); // 9.25% owner tax rate, rounded
    expect(totals.discountCents).toBe(0);
    expect(totals.totalCents).toBe(6163);
  });

  it("free shipping at or above the owner threshold; pickup is free; delivery uses its fee", () => {
    const settings = confirmedSettings();
    const at = computeTotals(
      [{ productId: 1, quantity: 1, unitCents: 7500, totalCents: 7500, name: "Hoodie" }],
      settings, "shipping",
    );
    expect(at.fulfillmentCents).toBe(0);
    const pickup = computeTotals(
      [{ productId: 1, quantity: 1, unitCents: 2500, totalCents: 2500, name: "Tee" }],
      settings, "pickup",
    );
    expect(pickup.fulfillmentCents).toBe(0);
    const delivery = computeTotals(
      [{ productId: 1, quantity: 1, unitCents: 2500, totalCents: 2500, name: "Tee" }],
      settings, "delivery",
    );
    expect(delivery.fulfillmentCents).toBe(500);
  });

  it("blocks checkout when store rules are unconfirmed", () => {
    expect(() =>
      computeTotals(
        [{ productId: 1, quantity: 1, unitCents: 2500, totalCents: 2500, name: "Tee" }],
        DEFAULT_STORE_SETTINGS, "shipping",
      ),
    ).toThrow(/not confirmed the store rules/);
  });

  it("rejects empty orders and bad quantities", () => {
    expect(() => computeTotals([], confirmedSettings())).toThrow();
    expect(() =>
      computeTotals(
        [{ productId: 1, quantity: 0, unitCents: 100, totalCents: 0, name: "x" }],
        confirmedSettings(),
      )
    ).toThrow();
  });
});

describe("ownership", () => {
  it("allows owner and admin, rejects others", () => {
    expect(() => assertOwnership(7, 7)).not.toThrow();
    expect(() => assertOwnership(7, 8, true)).not.toThrow();
    expect(() => assertOwnership(7, 8)).toThrow("Unauthorized");
    expect(() => assertOwnership(null, 8)).toThrow("Unauthorized");
  });
});

describe("demo mode is never paid-capable", () => {
  it("defaults to demo when Square is explicitly unconfigured", () => {
    expect(resolvePaymentMode({} as NodeJS.ProcessEnv)).toBe("demo");
    expect(resolvePaymentMode({ PAYMENT_MODE: "demo" } as NodeJS.ProcessEnv)).toBe("demo");
    expect(validateSquareConfig({} as NodeJS.ProcessEnv)).toEqual([]);
    expect(validateSquareConfig({ PAYMENT_MODE: "demo" } as NodeJS.ProcessEnv)).toEqual([]);
  });
  it("partial Square config fails validation naming missing vars, and resolves demo", () => {
    const partial = { PAYMENT_MODE: "square", SQUARE_ACCESS_TOKEN: "secret-value" } as NodeJS.ProcessEnv;
    const problems = validateSquareConfig(partial);
    expect(problems.join(" ")).toContain("SQUARE_LOCATION_ID");
    expect(problems.join(" ")).toContain("SQUARE_WEBHOOK_SIGNATURE_KEY");
    expect(problems.join(" ")).toContain("SQUARE_WEBHOOK_NOTIFICATION_URL");
    expect(problems.join(" ")).not.toContain("secret-value");
    expect(resolvePaymentMode(partial)).toBe("demo");
    // Token+location without the webhook half is still half-configured.
    expect(resolvePaymentMode({ PAYMENT_MODE: "square", SQUARE_ACCESS_TOKEN: "x", SQUARE_LOCATION_ID: "loc" } as NodeJS.ProcessEnv)).toBe("demo");
    // Any Square value present in demo mode also requires the complete set.
    expect(validateSquareConfig({ PAYMENT_MODE: "demo", SQUARE_ENVIRONMENT: "sandbox" } as NodeJS.ProcessEnv).join(" "))
      .toContain("SQUARE_ACCESS_TOKEN");
    expect(validateSquareConfig({ PAYMENT_MODE: "demo", SQUARE_FOO: "1" } as NodeJS.ProcessEnv).join(" "))
      .toContain("SQUARE_ACCESS_TOKEN");
  });
  it("rejects invalid payment mode, environment, and webhook URL", () => {
    expect(validateSquareConfig({ PAYMENT_MODE: "live" } as NodeJS.ProcessEnv).join(" ")).toContain("PAYMENT_MODE");
    expect(validateSquareConfig({ ...completeSquareEnv, SQUARE_ENVIRONMENT: "staging" }).join(" "))
      .toContain("SQUARE_ENVIRONMENT");
    expect(validateSquareConfig({ ...completeSquareEnv, SQUARE_WEBHOOK_NOTIFICATION_URL: "https://YOUR-DOMAIN/api/webhooks/square" }).join(" "))
      .toContain("SQUARE_WEBHOOK_NOTIFICATION_URL");
    expect(validateSquareConfig({ ...completeSquareEnv, SQUARE_WEBHOOK_NOTIFICATION_URL: "http://legz.example/api/webhooks/square" }).join(" "))
      .toContain("SQUARE_WEBHOOK_NOTIFICATION_URL");
  });
  it("square mode with the complete configuration enables square", () => {
    expect(validateSquareConfig(completeSquareEnv)).toEqual([]);
    expect(resolvePaymentMode(completeSquareEnv)).toBe("square");
    // Complete config with explicit demo stays demo (payments disabled).
    expect(resolvePaymentMode({ ...completeSquareEnv, PAYMENT_MODE: "demo" })).toBe("demo");
  });
});

describe("Square webhook signature", () => {
  const key = "test-signature-key";
  const url = "https://example.com/api/webhooks/square";
  const body = JSON.stringify({ type: "payment.updated", event_id: "evt_1" });
  const sig = createHmac("sha256", key).update(url + body).digest("base64");

  it("accepts a valid signature", () => {
    expect(
      verifySquareSignature({ rawBody: body, signature: sig, signatureKey: key, notificationUrl: url })
    ).toBe(true);
  });
  it("rejects tampered body, wrong key, and missing inputs", () => {
    expect(
      verifySquareSignature({ rawBody: body + "x", signature: sig, signatureKey: key, notificationUrl: url })
    ).toBe(false);
    expect(
      verifySquareSignature({ rawBody: body, signature: sig, signatureKey: "wrong", notificationUrl: url })
    ).toBe(false);
    expect(
      verifySquareSignature({ rawBody: body, signature: undefined, signatureKey: key, notificationUrl: url })
    ).toBe(false);
    expect(
      verifySquareSignature({ rawBody: body, signature: sig, signatureKey: undefined, notificationUrl: url })
    ).toBe(false);
  });
});

describe("Square payment link request shape", () => {
  it("sends server-priced line items + reference_id + idempotency key", async () => {
    let captured: any = null;
    const fakeFetch = async (url: string, init: any) => {
      captured = { url, body: JSON.parse(init.body), headers: init.headers };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          payment_link: { id: "pl_1", url: "https://square.link/u/test", order_id: "sq_order_1" },
        }),
      } as Response;
    };
    const result = await createSquarePaymentLink({
      orderId: 42,
      lineItems: [{ name: "Legz Tee", quantity: 2, unitCents: 2500 }],
      shippingCents: 1000,
      taxCents: 400,
      env: completeSquareEnv,
      fetchFn: fakeFetch as typeof fetch,
    });
    expect(result.checkoutUrl).toBe("https://square.link/u/test");
    expect(captured.url).toContain("connect.squareupsandbox.com/v2/online-checkout/payment-links");
    expect(captured.body.idempotency_key).toBe("legz-order-42");
    expect(captured.body.order.reference_id).toBe("42");
    expect(captured.body.order.location_id).toBe("loc_1");
    const total = captured.body.order.line_items.reduce(
      (sum: number, li: any) => sum + li.base_price_money.amount * Number(li.quantity),
      0
    );
    expect(total).toBe(6400);
    expect(captured.headers.Authorization).toBe("Bearer tok");
  });
});

describe("Square payment link hardening", () => {
  it("refuses to create a link from half-configured Square without calling Square", async () => {
    let calls = 0;
    const fakeFetch = async () => { calls++; return { ok: true, status: 200, json: async () => ({}) } as Response; };
    await expect(createSquarePaymentLink({
      orderId: 42,
      lineItems: [{ name: "Legz Tee", quantity: 1, unitCents: 2500 }],
      shippingCents: 1000,
      taxCents: 200,
      env: { SQUARE_ACCESS_TOKEN: "tok", SQUARE_LOCATION_ID: "loc_1" } as NodeJS.ProcessEnv,
      fetchFn: fakeFetch as typeof fetch,
    })).rejects.toThrow(/SQUARE_WEBHOOK_SIGNATURE_KEY/);
    expect(calls).toBe(0);
  });

  it("deletes a payment link by id (idempotent on 404)", async () => {
    const calls: any[] = [];
    const fakeFetch = async (url: string, init: any) => {
      calls.push({ url, method: init.method, headers: init.headers });
      return calls.length === 1
        ? { ok: true, status: 200, json: async () => ({ id: "pl_1" }) } as Response
        : { ok: false, status: 404, json: async () => ({ errors: [{ code: "NOT_FOUND" }] }) } as Response;
    };
    const env = { SQUARE_ACCESS_TOKEN: "tok", SQUARE_ENVIRONMENT: "sandbox" } as NodeJS.ProcessEnv;
    await expect(deleteSquarePaymentLink({ paymentLinkId: "pl_1", env, fetchFn: fakeFetch as typeof fetch }))
      .resolves.toEqual({ paymentLinkId: "pl_1", alreadyGone: false });
    await expect(deleteSquarePaymentLink({ paymentLinkId: "pl_1", env, fetchFn: fakeFetch as typeof fetch }))
      .resolves.toEqual({ paymentLinkId: "pl_1", alreadyGone: true });
    expect(calls[0].method).toBe("DELETE");
    expect(calls[0].url).toContain("connect.squareupsandbox.com/v2/online-checkout/payment-links/pl_1");
    expect(calls[0].headers.Authorization).toBe("Bearer tok");
  });

  it("surfaces deactivation failures", async () => {
    const fakeFetch = async () => ({ ok: false, status: 500, json: async () => ({ errors: [{ code: "INTERNAL" }] }) }) as Response;
    await expect(deleteSquarePaymentLink({
      paymentLinkId: "pl_1",
      env: { SQUARE_ACCESS_TOKEN: "tok" } as NodeJS.ProcessEnv,
      fetchFn: fakeFetch as typeof fetch,
    })).rejects.toThrow(/deactivation failed \(500\)/);
  });
});

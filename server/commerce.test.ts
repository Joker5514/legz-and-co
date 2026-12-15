import { describe, expect, it } from "vitest";
import { createHmac } from "crypto";
import {
  toCents,
  formatCents,
  computeTotals,
  assertOwnership,
  resolvePaymentMode,
} from "./pricing";
import { verifySquareSignature, createSquarePaymentLink } from "./square";

describe("server pricing", () => {
  it("converts decimal dollars to integer cents", () => {
    expect(toCents("19.99")).toBe(1999);
    expect(toCents(0)).toBe(0);
    expect(toCents(null)).toBe(0);
    expect(formatCents(1999)).toBe("19.99");
  });

  it("computes subtotal/shipping/tax/total server-side", () => {
    const totals = computeTotals([
      { productId: 1, quantity: 2, unitCents: 2500, totalCents: 5000, name: "Tee" },
    ]);
    expect(totals.subtotalCents).toBe(5000);
    expect(totals.shippingCents).toBe(1000); // under $100
    expect(totals.taxCents).toBe(400); // 8%
    expect(totals.discountCents).toBe(0);
    expect(totals.totalCents).toBe(6400);
  });

  it("free shipping over $100", () => {
    const totals = computeTotals([
      { productId: 1, quantity: 1, unitCents: 15000, totalCents: 15000, name: "Hoodie" },
    ]);
    expect(totals.shippingCents).toBe(0);
    expect(totals.totalCents).toBe(15000 + 1200);
  });

  it("rejects empty orders and bad quantities", () => {
    expect(() => computeTotals([])).toThrow();
    expect(() =>
      computeTotals([{ productId: 1, quantity: 0, unitCents: 100, totalCents: 0, name: "x" }])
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
  it("defaults to demo", () => {
    expect(resolvePaymentMode({} as NodeJS.ProcessEnv)).toBe("demo");
    expect(resolvePaymentMode({ PAYMENT_MODE: "demo" } as NodeJS.ProcessEnv)).toBe("demo");
  });
  it("square mode without credentials falls back to demo", () => {
    expect(resolvePaymentMode({ PAYMENT_MODE: "square" } as NodeJS.ProcessEnv)).toBe("demo");
    expect(
      resolvePaymentMode({ PAYMENT_MODE: "square", SQUARE_ACCESS_TOKEN: "x" } as NodeJS.ProcessEnv)
    ).toBe("demo");
  });
  it("square mode with credentials enables square", () => {
    expect(
      resolvePaymentMode({
        PAYMENT_MODE: "square",
        SQUARE_ACCESS_TOKEN: "x",
        SQUARE_LOCATION_ID: "loc",
      } as NodeJS.ProcessEnv)
    ).toBe("square");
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
      env: {
        SQUARE_ACCESS_TOKEN: "tok",
        SQUARE_LOCATION_ID: "loc_1",
        SQUARE_ENVIRONMENT: "sandbox",
      } as NodeJS.ProcessEnv,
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

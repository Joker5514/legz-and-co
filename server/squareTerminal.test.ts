import { describe, expect, it, vi } from "vitest";
import {
  cancelTerminalCheckout,
  createTerminalCheckout,
  createTerminalDeviceCode,
  getSquarePayment,
  getTerminalCheckout,
  listTerminalDevices,
  parseTerminalCheckout,
  paymentMatchesSale,
} from "./squareTerminal";
import { validateSquareConfig } from "./pricing";

const env = {
  PAYMENT_MODE: "square",
  SQUARE_ACCESS_TOKEN: "test-token",
  SQUARE_LOCATION_ID: "LOC1",
  SQUARE_WEBHOOK_SIGNATURE_KEY: "key",
  SQUARE_WEBHOOK_NOTIFICATION_URL: "https://example.com/api/webhooks/square",
  SQUARE_ENVIRONMENT: "sandbox",
} as NodeJS.ProcessEnv;

function fakeFetch(responseBody: any, status = 200) {
  const calls: { url: string; init: any }[] = [];
  const fetchFn = vi.fn(async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    return { ok: status < 300, status, json: async () => responseBody } as Response;
  });
  return { fetchFn: fetchFn as unknown as typeof fetch, calls };
}

describe("Square Terminal client", () => {
  it("creates a checkout for the exact server amount on the paired device", async () => {
    const { fetchFn, calls } = fakeFetch({
      checkout: {
        id: "chk_1", status: "PENDING",
        amount_money: { amount: 2420, currency: "USD" },
        device_options: { device_id: "dev_1" }, reference_id: "42",
      },
    });
    const out = await createTerminalCheckout({
      orderId: 42, amountCents: 2420, deviceId: "dev_1", env, fetchFn,
    });
    expect(out).toMatchObject({ checkoutId: "chk_1", status: "PENDING", amountCents: 2420 });
    expect(calls[0].url).toBe("https://connect.squareupsandbox.com/v2/terminals/checkouts");
    const body = JSON.parse(calls[0].init.body);
    expect(body.checkout.amount_money).toEqual({ amount: 2420, currency: "USD" });
    expect(body.checkout.device_options.device_id).toBe("dev_1");
    expect(body.checkout.reference_id).toBe("42");
    expect(body.idempotency_key).toBe("legz-pos-42");
    // Token goes to Square only, in the header.
    expect(calls[0].init.headers.Authorization).toBe("Bearer test-token");
  });

  it("refuses checkout without a device or with a bad amount", async () => {
    const { fetchFn } = fakeFetch({});
    await expect(createTerminalCheckout({ orderId: 1, amountCents: 100, deviceId: "", env, fetchFn }))
      .rejects.toThrow(/paired/);
    await expect(createTerminalCheckout({ orderId: 1, amountCents: 0, deviceId: "d", env, fetchFn }))
      .rejects.toThrow(/positive/);
  });

  it("gets and cancels a checkout", async () => {
    const get = fakeFetch({ checkout: { id: "chk_1", status: "COMPLETED", amount_money: { amount: 500, currency: "USD" }, payment_ids: ["pay_1"] } });
    expect(await getTerminalCheckout({ checkoutId: "chk_1", env, fetchFn: get.fetchFn }))
      .toMatchObject({ status: "COMPLETED", paymentIds: ["pay_1"] });
    expect(get.calls[0].url).toContain("/v2/terminals/checkouts/chk_1");

    const cancel = fakeFetch({ checkout: { id: "chk_1", status: "CANCELED" } });
    expect((await cancelTerminalCheckout({ checkoutId: "chk_1", env, fetchFn: cancel.fetchFn })).status)
      .toBe("CANCELED");
    expect(cancel.calls[0].url).toContain("/v2/terminals/checkouts/chk_1/cancel");
  });

  it("creates a pairing device code and lists devices", async () => {
    const code = fakeFetch({ device_code: { id: "dc_1", code: "ABCD12", status: "UNPAIRED" } });
    expect(await createTerminalDeviceCode({ env, fetchFn: code.fetchFn }))
      .toMatchObject({ code: "ABCD12" });
    const body = JSON.parse(code.calls[0].init.body);
    expect(body.device_code).toMatchObject({ product_type: "TERMINAL_API", location_id: "LOC1" });

    const list = fakeFetch({ devices: [{ id: "dev_1", attributes: { name: "Counter" }, status: { category: "AVAILABLE" } }] });
    expect(await listTerminalDevices({ env, fetchFn: list.fetchFn }))
      .toEqual([{ deviceId: "dev_1", name: "Counter", status: "AVAILABLE", locationId: null }]);
  });

  it("surfaces Square errors without leaking the token", async () => {
    const { fetchFn } = fakeFetch({ errors: [{ code: "BAD_REQUEST" }] }, 400);
    await expect(getTerminalCheckout({ checkoutId: "x", env, fetchFn }))
      .rejects.toThrow(/400/);
  });
});

describe("tap payment verification", () => {
  it("reads the payment back from Square", async () => {
    const { fetchFn, calls } = fakeFetch({
      payment: { id: "pay_1", status: "COMPLETED", amount_money: { amount: 1100, currency: "USD" }, location_id: "LOC1" },
    });
    const p = await getSquarePayment({ paymentId: "pay_1", env, fetchFn });
    expect(p).toMatchObject({ paymentId: "pay_1", amountCents: 1100, locationId: "LOC1" });
    expect(calls[0].url).toContain("/v2/payments/pay_1");
  });

  it("exact amount + USD + COMPLETED only", () => {
    const ok = { status: "COMPLETED", amountCents: 1100, currency: "USD" };
    expect(paymentMatchesSale(ok, 1100).ok).toBe(true);
    expect(paymentMatchesSale(ok, 1101).ok).toBe(false);
    expect(paymentMatchesSale({ ...ok, status: "APPROVED" }, 1100).ok).toBe(false);
    expect(paymentMatchesSale({ ...ok, currency: "CAD" }, 1100).ok).toBe(false);
  });
});

describe("parseTerminalCheckout", () => {
  it("parses webhook object shape and rejects garbage", () => {
    expect(parseTerminalCheckout({ checkout: { id: "c1", status: "COMPLETED" } })?.checkoutId).toBe("c1");
    expect(parseTerminalCheckout({})).toBeNull();
    expect(parseTerminalCheckout(null)).toBeNull();
  });
});

describe("env validation", () => {
  it("SQUARE_TERMINAL_DEVICE_ID alone does not arm/half-configure payments", () => {
    expect(validateSquareConfig({ SQUARE_TERMINAL_DEVICE_ID: "dev_1" } as NodeJS.ProcessEnv)).toEqual([]);
  });
});

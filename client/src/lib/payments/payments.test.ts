import { describe, expect, it } from "vitest";
import { createTapToPayCollector, getNativeTapToPayPlugin } from "./nativeTapToPay";
import { methodStatus } from "./index";

const sale = { orderId: 42, orderNumber: "ORD-1", totalCents: 1100 };

describe("tap to pay bridge", () => {
  it("web (no native plugin) is honestly unavailable, never fakes a charge", async () => {
    const c = createTapToPayCollector(null);
    expect((await c.availability()).available).toBe(false);
    const out = await c.collect(sale);
    expect(out.status).toBe("unavailable");
  });

  it("getNativeTapToPayPlugin requires a native platform + plugin", () => {
    expect(getNativeTapToPayPlugin({})).toBeNull();
    expect(
      getNativeTapToPayPlugin({ Capacitor: { isNativePlatform: () => false, Plugins: {} } }),
    ).toBeNull();
    const plugin = { collectPayment: async () => ({ paymentId: "p1", status: "COMPLETED" }) };
    expect(
      getNativeTapToPayPlugin({
        Capacitor: { isNativePlatform: () => true, Plugins: { LegzTapToPay: plugin } },
      }),
    ).toBe(plugin);
  });

  it("native collect passes the server-priced amount and returns payment id", async () => {
    let seen: any;
    const c = createTapToPayCollector({
      isAvailable: async () => ({ available: true }),
      authorize: async () => ({ authorized: true }),
      collectPayment: async (opts) => {
        seen = opts;
        return { paymentId: "pay_123", status: "COMPLETED" };
      },
    });
    expect(await c.collect(sale)).toEqual({ status: "paid", paymentId: "pay_123" });
    expect(seen.amountCents).toBe(1100);
    expect(seen.referenceId).toBe("42");
  });

  it("native cancellation maps to cancelled, not failed", async () => {
    const c = createTapToPayCollector({
      isAvailable: async () => ({ available: true }),
      authorize: async () => ({ authorized: true }),
      collectPayment: async () => {
        throw new Error("User cancelled");
      },
    });
    expect((await c.collect(sale)).status).toBe("cancelled");
  });
});

describe("methodStatus", () => {
  it("defaults to unavailable while status loads", () => {
    expect(methodStatus(undefined, "terminal").available).toBe(false);
    expect(
      methodStatus([{ method: "cash", available: true }], "cash").available,
    ).toBe(true);
  });
});

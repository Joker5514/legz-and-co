import { afterEach, describe, expect, it } from "vitest";
import {
  checkoutBlockers,
  computeTotals,
  deliveryAreaAllows,
  normalizePersonalization,
} from "./pricing";
import {
  buildOrderTimeline,
  contactIntakeProblems,
  contactMatchesOrder,
  ownerAlertChannels,
  settingsFromSnapshot,
  settingsSnapshotForOrder,
} from "./storefront";
import { DEFAULT_STORE_SETTINGS, mergeStoreSettings, confirmStoreSettings } from "./storeSettings";
import { confirmedSettings } from "./test/testSettings";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

const line = { productId: 1, quantity: 1, unitCents: 2500, totalCents: 2500, name: "Tee" };

describe("settings-driven checkout gating", () => {
  it("blocks every method until rules are confirmed, with plain blockers", () => {
    for (const method of ["pickup", "delivery", "shipping"] as const) {
      const blockers = checkoutBlockers(DEFAULT_STORE_SETTINGS, method);
      expect(blockers.join(" ")).toMatch(/not confirmed the store rules/);
      expect(blockers.join(" ")).toMatch(/Confirm the tax rate/);
      expect(() => computeTotals([line], DEFAULT_STORE_SETTINGS, method)).toThrow(
        /not confirmed/,
      );
    }
  });

  it("blocks a disabled fulfillment method even when rules are confirmed", () => {
    const shippingOnly = confirmStoreSettings(
      mergeStoreSettings(DEFAULT_STORE_SETTINGS, {
        contactEmail: "shop@example.test",
        shipping: { enabled: true, feeCents: 700, freeThresholdCents: null },
        taxRateBps: 800,
        turnaround: "2 days",
        ownerAlerts: { email: "owner@example.test" },
      }),
      2,
    );
    expect(checkoutBlockers(shippingOnly, "shipping")).toEqual([]);
    expect(checkoutBlockers(shippingOnly, "pickup").join(" ")).toMatch(/Pickup is not offered/);
    expect(checkoutBlockers(shippingOnly, "delivery").join(" ")).toMatch(
      /Local delivery is not offered/,
    );
    expect(() => computeTotals([line], shippingOnly, "pickup")).toThrow(/Pickup is not offered/);
  });

  it("snapshot strips owner alert contacts and round-trips for re-pricing", () => {
    const settings = confirmedSettings();
    const snapshot = settingsSnapshotForOrder(settings);
    expect(JSON.stringify(snapshot)).not.toContain("owner@example.test");
    const restored = settingsFromSnapshot(snapshot);
    expect(restored?.taxRateBps).toBe(925);
    expect(restored?.shipping.feeCents).toBe(700);
    expect(settingsFromSnapshot({ bogus: true })).toBeNull();
    expect(settingsFromSnapshot(null)).toBeNull();
  });
});

describe("delivery area validation", () => {
  it("accepts listed cities and rejects others", () => {
    expect(deliveryAreaAllows("Mobile and Saraland", { city: "Mobile", postalCode: "36602" })).toBe(true);
    expect(deliveryAreaAllows("Mobile and Saraland", { city: "saraland", postalCode: "36571" })).toBe(true);
    expect(deliveryAreaAllows("Mobile and Saraland", { city: "Pensacola", postalCode: "32501" })).toBe(false);
  });

  it("enforces ZIP codes exactly when the owner lists them", () => {
    expect(deliveryAreaAllows("ZIPs 36602 and 36695", { city: "Mobile", postalCode: "36602" })).toBe(true);
    expect(deliveryAreaAllows("ZIPs 36602 and 36695", { city: "Mobile", postalCode: "36603" })).toBe(false);
  });
});

describe("personalization normalization", () => {
  it("reads structured personalization and requires text when selected", () => {
    expect(normalizePersonalization({ personalization: { nameAddOn: true, text: "  Heather " } }))
      .toEqual({ text: "Heather", nameAddOn: true, selected: true });
    const blank = normalizePersonalization({ personalization: { nameAddOn: true, text: "   " } });
    expect(blank.selected).toBe(true);
    expect(blank.text).toBeNull(); // priceItems rejects this combination
  });

  it("reads legacy customizationData from the customizer", () => {
    expect(
      normalizePersonalization({ customizationData: { designText: "Faith", shirtColor: "#111" } }),
    ).toEqual({ text: "Faith", nameAddOn: false, selected: true });
    expect(normalizePersonalization({ customizationData: { shirtColor: "#111" } }))
      .toEqual({ text: null, nameAddOn: false, selected: false });
    expect(normalizePersonalization({})).toEqual({ text: null, nameAddOn: false, selected: false });
  });
});

describe("order tracking privacy helpers", () => {
  it("matches checkout email case-insensitively and phone by last 10 digits", () => {
    const known = ["Buyer@Example.test", "+1 (251) 555-0100", null];
    expect(contactMatchesOrder("buyer@example.test", known)).toBe(true);
    expect(contactMatchesOrder("251-555-0100", known)).toBe(true);
    expect(contactMatchesOrder("other@example.test", known)).toBe(false);
    expect(contactMatchesOrder("251-555-9999", known)).toBe(false);
    expect(contactMatchesOrder("", known)).toBe(false);
  });

  it("builds a plain-English timeline per fulfillment method", () => {
    const pickup = buildOrderTimeline({ status: "processing", paymentStatus: "paid", fulfillmentMethod: "pickup" });
    expect(pickup.map((s) => s.label)).toContain("Ready for pickup");
    expect(pickup.find((s) => s.key === "processing")?.state).toBe("current");
    const shipped = buildOrderTimeline({ status: "shipped", paymentStatus: "paid", fulfillmentMethod: "shipping" });
    expect(shipped.find((s) => s.key === "shipped")?.state).toBe("current");
    expect(shipped.find((s) => s.key === "delivered")?.state).toBe("upcoming");
    const cancelled = buildOrderTimeline({ status: "cancelled", paymentStatus: "unpaid" });
    expect(cancelled[cancelled.length - 1]).toMatchObject({ label: "Cancelled", state: "current" });
  });
});

describe("contact intake validation and owner alerts", () => {
  it("requires name, message, and a phone or email", () => {
    expect(contactIntakeProblems({ name: "", message: "" }).join(" ")).toMatch(/Enter your name/);
    expect(
      contactIntakeProblems({ name: "Sam", message: "Help" }).join(" "),
    ).toMatch(/phone number or email/);
    expect(
      contactIntakeProblems({ name: "Sam", message: "Help", email: "not-an-email" }).join(" "),
    ).toMatch(/valid email/);
    expect(
      contactIntakeProblems({ name: "Sam", message: "Help", phone: "(251) 555-0100" }),
    ).toEqual([]);
    expect(
      contactIntakeProblems({ name: "Sam", message: "Help", email: "sam@example.test", orderNumber: "ORD-1" }),
    ).toEqual([]);
  });

  it("alert channels exist only when a provider is configured", () => {
    const settings = confirmedSettings(); // ownerAlerts.email set, no phone
    expect(ownerAlertChannels(settings, {} as NodeJS.ProcessEnv)).toEqual([]);
    expect(
      ownerAlertChannels(settings, {
        RESEND_API_KEY: "test-key",
        EMAIL_FROM: "shop@example.test",
      } as NodeJS.ProcessEnv),
    ).toEqual([{ channel: "email", recipient: "owner@example.test" }]);
  });
});

function caller(role: "user" | "super_admin" | null = null) {
  const ctx: TrpcContext = {
    user: role
      ? {
          id: 1,
          openId: "storefront-test",
          email: "user@example.test",
          name: "User",
          loginMethod: "test",
          role,
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        }
      : null,
    req: { protocol: "https", headers: {}, ip: "127.0.0.1" } as TrpcContext["req"],
    res: { clearCookie: () => undefined } as unknown as TrpcContext["res"],
  };
  return appRouter.createCaller(ctx);
}

describe("public contact / tracking / gated programs (no DB in unit env)", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  afterEach(() => {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    delete process.env.ENABLE_MOCK_DEMO_ROUTES;
  });

  it("rejects contact messages with no way to reply", async () => {
    await expect(
      caller().support.contact({ name: "Sam", message: "Where is my order?" } as any),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("never fakes contact success when the database is unavailable", async () => {
    await expect(
      caller().support.contact({
        name: "Sam",
        email: "sam@example.test",
        message: "Where is my order?",
        orderNumber: "ORD-123",
      }),
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("tracking requires order number + contact and fails closed without DB", async () => {
    await expect(
      caller().orders.track({ orderNumber: "", contact: "" } as any),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(
      caller().orders.track({ orderNumber: "ORD-123", contact: "sam@example.test" }),
    ).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("loyalty and referral programs are gated not-configured in production", async () => {
    process.env.NODE_ENV = "production";
    await expect(caller("user").loyalty.getAccount()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringMatching(/not configured/),
    });
    await expect(caller("user").referrals.generateCode()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: expect.stringMatching(/not configured/),
    });
    await expect(caller("user").referrals.list()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
    });
  });
});

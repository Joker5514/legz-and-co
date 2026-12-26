import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import {
  buildOwnerSummary,
  canPublishTransition,
  ownerProductCreateSchema,
  ownerProductUpdateSchema,
  ownerVariantCreateSchema,
  serializeProduct,
  stagingImportPlan,
} from "./ownerSimple";
import {
  DEFAULT_STORE_SETTINGS,
  confirmStoreSettings,
  mergeStoreSettings,
  parseStoreSettings,
  storeSettingsBlockers,
} from "./storeSettings";

function ctx(role: "user" | "management_admin" | "super_admin" | null): TrpcContext {
  return {
    user: role
      ? {
          id: role === "super_admin" ? 1 : role === "management_admin" ? 2 : 3,
          openId: `owner-test-${role}`,
          email: `${role}@example.com`,
          name: role,
          loginMethod: "test",
          role,
          createdAt: new Date(),
          updatedAt: new Date(),
          lastSignedIn: new Date(),
        }
      : null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => undefined } as unknown as TrpcContext["res"],
  };
}

describe("owner product editor validation", () => {
  it("accepts a simple product with variants and defaults it inactive", () => {
    const parsed = ownerProductCreateSchema.parse({
      name: "Faith Hope Love Crewneck",
      basePriceCents: 1800,
      imageUrl: "https://example.com/crewneck.jpg",
      sku: "LEGZ-CREW-001",
      variants: [
        { name: "Large / Cream", size: "L", color: "Cream", stock: 4, sku: "LEGZ-CREW-L" },
      ],
    });
    expect(parsed.status).toBe("inactive");
    expect(parsed.variants[0]).toMatchObject({ priceModifierCents: 0, status: "active" });
  });

  it("rejects negative base prices, bad SKUs, bad image URLs, and empty updates", () => {
    expect(() =>
      ownerProductCreateSchema.parse({ name: "Tee", basePriceCents: -1 }),
    ).toThrow();
    expect(() =>
      ownerProductCreateSchema.parse({ name: "Tee", basePriceCents: 1000, sku: "bad sku!" }),
    ).toThrow();
    expect(() =>
      ownerProductCreateSchema.parse({
        name: "Tee",
        basePriceCents: 1000,
        imageUrl: "javascript:alert(1)",
      }),
    ).toThrow();
    expect(() => ownerProductUpdateSchema.parse({ id: 1 })).toThrow(/at least one/);
  });

  it("allows a negative variant modifier at schema level; service checks final price", () => {
    const parsed = ownerVariantCreateSchema.parse({
      productId: 1,
      name: "Small",
      priceModifierCents: -200,
    });
    expect(parsed.priceModifierCents).toBe(-200);
  });

  it("coalesces Lane D squareImageUrl when owner imageUrl is unset", () => {
    const product = serializeProduct({
      id: 9,
      name: "Imported tee",
      basePrice: "18.00",
      imageUrl: null,
      squareImageUrl: "https://square.example/tee.jpg",
      status: "active",
    });
    expect(product.imageUrl).toBe("https://square.example/tee.jpg");
    expect(product.basePriceCents).toBe(1800);
  });
});

describe("owner store settings", () => {
  it("defaults are unset and produce plain-English blockers", () => {
    expect(DEFAULT_STORE_SETTINGS.storeRulesConfirmed).toBe(false);
    expect(DEFAULT_STORE_SETTINGS.taxRateBps).toBeNull();
    expect(storeSettingsBlockers(DEFAULT_STORE_SETTINGS)).toContain("Confirm the tax rate.");
    expect(storeSettingsBlockers(DEFAULT_STORE_SETTINGS)).toContain(
      "Turn on pickup, local delivery, or shipping.",
    );
  });

  it("merge resets confirmation and confirm succeeds only when rules are complete", () => {
    const merged = mergeStoreSettings(DEFAULT_STORE_SETTINGS, {
      contactPhone: "(251) 555-0100",
      pickup: { enabled: true, location: "Mobile pickup", hours: "Mon-Fri 9-5" },
      taxRateBps: 800,
      turnaround: "2-3 business days",
      ownerAlerts: { email: "owner@example.com" },
    });
    expect(merged.storeRulesConfirmed).toBe(false);
    const confirmed = confirmStoreSettings(merged, 2, new Date("2026-12-23T16:00:00.000Z"));
    expect(confirmed).toMatchObject({
      storeRulesConfirmed: true,
      confirmedByUserId: 2,
      confirmedAt: "2026-12-23T16:00:00.000Z",
    });

    const edited = mergeStoreSettings(confirmed, { turnaround: "3-5 business days" });
    expect(edited.storeRulesConfirmed).toBe(false);
    expect(edited.confirmedAt).toBeNull();
  });

  it("rejects corrupt persisted settings instead of defaulting", () => {
    expect(() => parseStoreSettings({ ...DEFAULT_STORE_SETTINGS, taxRateBps: "8" })).toThrow(
      /owner_store_settings is invalid/,
    );
    expect(() => parseStoreSettings({ ...DEFAULT_STORE_SETTINGS, surprise: true })).toThrow(
      /owner_store_settings is invalid/,
    );
  });
});

describe("publish transitions", () => {
  it("allows preview/publish/pause/resume/rollback in the right states", () => {
    expect(canPublishTransition("draft", "preview").ok).toBe(true);
    expect(canPublishTransition("preview", "publish").ok).toBe(true);
    expect(canPublishTransition("live", "pause").ok).toBe(true);
    expect(canPublishTransition("paused", "resume").ok).toBe(true);
    expect(canPublishTransition("paused", "rollback").ok).toBe(true);
  });

  it("blocks nonsense transitions with plain-English reasons", () => {
    expect(canPublishTransition("draft", "pause")).toMatchObject({
      ok: false,
      reason: "Sales can only be paused while the store is live.",
    });
    expect(canPublishTransition("live", "resume").ok).toBe(false);
    expect(canPublishTransition("live", "preview").ok).toBe(false);
  });
});

describe("owner simple summary", () => {
  it("builds plain-English attention items and next actions without fake analytics", () => {
    const summary = buildOwnerSummary({
      state: "paused",
      paymentsPaused: true,
      storeRulesConfirmed: false,
      settingsBlockers: ["Confirm the tax rate."],
      newOrders: 2,
      ordersToday: 3,
      moneyTodayCents: 5400,
      unpaidOpen: 1,
      heldPaymentEvents: 1,
      pendingRefunds: 1,
      openTickets: 2,
      lowStockOptions: 3,
      productCount: 28,
      activeProductCount: 27,
      recentOrders: [],
    });
    expect(summary.moneyTodayCents).toBe(5400);
    expect(summary.needsAttention.map((i) => i.kind)).toEqual([
      "publish",
      "store_rules",
      "payment_check",
      "refunds",
      "customer_messages",
      "unpaid_orders",
      "low_stock",
    ]);
    expect(summary.needsAttention[2].message).toContain("Randy has the technical details");
    expect(summary.nextActions).toContain("Resume sales");
  });
});

describe("owner authorization", () => {
  it("public store status fails closed when no database is configured", async () => {
    const caller = appRouter.createCaller(ctx(null));
    await expect(caller.owner.storeStatus()).resolves.toMatchObject({
      state: "draft",
      acceptingOrders: false,
      salesPaused: true,
    });
  });

  it("regular users cannot use owner simple actions", async () => {
    const caller = appRouter.createCaller(ctx("user"));
    await expect(caller.owner.summary()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.owner.products.list()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.owner.settings.get()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(caller.owner.publish.publish()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("management_admin passes owner auth and reaches the database gate", async () => {
    const caller = appRouter.createCaller(ctx("management_admin"));
    await expect(caller.owner.summary()).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
    await expect(caller.owner.publish.pause()).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
  });

  it("hard product deletion and publish history stay super_admin-only", async () => {
    const manager = appRouter.createCaller(ctx("management_admin"));
    await expect(manager.owner.products.delete({ id: 1 })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(manager.owner.publish.history()).rejects.toMatchObject({ code: "FORBIDDEN" });

    const superAdmin = appRouter.createCaller(ctx("super_admin"));
    await expect(superAdmin.owner.products.delete({ id: 1 })).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
  });
});

describe("admin product management (Dec 26)", () => {
  it("accepts site-path product pictures and rejects script URLs", () => {
    expect(ownerProductCreateSchema.parse({
      name: "Tee", basePriceCents: 1100, imageUrl: "/products/2027-ball-dropped.webp",
    }).imageUrl).toBe("/products/2027-ball-dropped.webp");
    expect(() => ownerProductCreateSchema.parse({
      name: "Tee", basePriceCents: 1100, imageUrl: "javascript:alert(1)",
    })).toThrow();
  });
  it("staging import plan is idempotent by SKU (34 designs)", () => {
    const all = stagingImportPlan([]);
    expect(all.length).toBe(34);
    expect(stagingImportPlan(all.map((p) => p.sku)).length).toBe(0);
    expect(stagingImportPlan([all[0].sku]).length).toBe(33);
  });
  it("owner can import staging but only developer can hard-delete", async () => {
    const owner = appRouter.createCaller(ctx("management_admin"));
    await expect(owner.owner.products.importStaging()).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    await expect(owner.owner.products.delete({ id: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const customer = appRouter.createCaller(ctx("user"));
    await expect(customer.owner.products.importStaging()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

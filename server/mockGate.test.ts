import { afterEach, describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

type Role = NonNullable<TrpcContext["user"]>["role"];

const originalEnv = {
  NODE_ENV: process.env.NODE_ENV,
  ENABLE_MOCK_DEMO_ROUTES: process.env.ENABLE_MOCK_DEMO_ROUTES,
};

function restoreEnv() {
  if (originalEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalEnv.NODE_ENV;
  if (originalEnv.ENABLE_MOCK_DEMO_ROUTES === undefined) {
    delete process.env.ENABLE_MOCK_DEMO_ROUTES;
  } else {
    process.env.ENABLE_MOCK_DEMO_ROUTES = originalEnv.ENABLE_MOCK_DEMO_ROUTES;
  }
}

afterEach(restoreEnv);

function caller(role: Role = "super_admin") {
  const ctx: TrpcContext = {
    user: {
      id: 1,
      openId: "mock-gate-test-user",
      email: "owner@example.com",
      name: "Owner",
      loginMethod: "manus",
      role,
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    },
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => undefined } as unknown as TrpcContext["res"],
  };
  return appRouter.createCaller(ctx);
}

async function expectMockGated(promise: Promise<unknown>) {
  await expect(promise).rejects.toMatchObject({
    code: "PRECONDITION_FAILED",
    message: expect.stringMatching(/not configured.*mock\/demo.*disabled/i),
  });
}

describe("mock/demo router gating", () => {
  it("does not fake success or data in production by default", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.ENABLE_MOCK_DEMO_ROUTES;
    const api = caller();

    const calls: Array<[string, () => Promise<unknown>]> = [
      [
        "marketplace.importProducts",
        () =>
          api.marketplace.importProducts({
            source: "amazon",
            productUrl: "https://example.com/item",
            quantity: 1,
            margin: 50,
          }),
      ],
      [
        "marketplace.getImportedProducts",
        () => api.marketplace.getImportedProducts({}),
      ],
      [
        "marketplace.createFulfillmentOrder",
        () =>
          api.marketplace.createFulfillmentOrder({
            importedProductId: 1,
            quantity: 1,
            shippingAddress: "123 Main St",
          }),
      ],
      [
        "marketplace.getFulfillmentOrders",
        () => api.marketplace.getFulfillmentOrders({}),
      ],
      [
        "marketplace.updateFulfillmentStatus",
        () =>
          api.marketplace.updateFulfillmentStatus({
            orderId: 1,
            status: "shipped",
          }),
      ],
      [
        "marketplace.getMarketplaceAnalytics",
        () => api.marketplace.getMarketplaceAnalytics(),
      ],
      [
        "design.generateDesign",
        () => api.design.generateDesign({ prompt: "crown" }),
      ],
      [
        "design.saveDesign",
        () =>
          api.design.saveDesign({
            designId: "1",
            name: "Crown",
            imageUrl: "https://example.com/design.png",
          }),
      ],
      ["design.getSavedDesigns", () => api.design.getSavedDesigns()],
      ["design.deleteDesign", () => api.design.deleteDesign({ designId: "1" })],
      [
        "marketing.createCampaign",
        () =>
          api.marketing.createCampaign({
            name: "Launch",
            description: "Launch",
            budget: 100,
            platforms: ["facebook"],
            targetAudience: "Mobile",
          }),
      ],
      ["marketing.listCampaigns", () => api.marketing.listCampaigns({})],
      [
        "marketing.approveCampaign",
        () => api.marketing.approveCampaign({ campaignId: 1 }),
      ],
      [
        "marketing.monitorKeywords",
        () =>
          api.marketing.monitorKeywords({
            keywords: ["legz"],
            platforms: ["facebook"],
          }),
      ],
      [
        "marketing.getCampaignMetrics",
        () => api.marketing.getCampaignMetrics({ campaignId: 1 }),
      ],
      ["spinner.getActiveWheel", () => api.spinner.getActiveWheel()],
      ["spinner.spin", () => api.spinner.spin({ wheelId: 1 })],
      [
        "referral.generateReferralCode",
        () => api.referral.generateReferralCode(),
      ],
      ["referral.getReferralStats", () => api.referral.getReferralStats()],
      [
        "referral.validateReferralCode",
        () => api.referral.validateReferralCode({ code: "PRESS-ABCD1234" }),
      ],
    ];

    for (const [, call] of calls) {
      await expectMockGated(call());
    }
  });

  it("keeps production gated even if the demo flag is set", async () => {
    process.env.NODE_ENV = "production";
    process.env.ENABLE_MOCK_DEMO_ROUTES = "1";
    const api = caller();

    await expectMockGated(api.marketplace.getMarketplaceAnalytics());
    await expectMockGated(api.spinner.spin({ wheelId: 1 }));
  });

  it("keeps non-production gated until the demo flag is explicit", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.ENABLE_MOCK_DEMO_ROUTES;

    await expectMockGated(
      caller().marketing.getCampaignMetrics({ campaignId: 1 })
    );
  });

  it("preserves mock behavior only for explicit non-production demo mode", async () => {
    process.env.NODE_ENV = "development";
    process.env.ENABLE_MOCK_DEMO_ROUTES = "1";
    const api = caller();

    await expect(
      api.marketplace.getMarketplaceAnalytics()
    ).resolves.toMatchObject({
      totalRevenue: 1249.75,
      topSource: "amazon",
    });
    await expect(
      api.design.generateDesign({ prompt: "crown" })
    ).resolves.toMatchObject({
      imageUrl: expect.stringContaining("via.placeholder.com"),
    });
    await expect(
      api.marketing.getCampaignMetrics({ campaignId: 7 })
    ).resolves.toMatchObject({
      campaignId: 7,
      impressions: 50000,
    });
    await expect(api.spinner.getActiveWheel()).resolves.toMatchObject({
      name: "Lucky Spin",
    });
    await expect(api.spinner.spin({ wheelId: 1 })).resolves.toMatchObject({
      success: true,
    });
    await expect(api.referral.getReferralStats()).resolves.toMatchObject({
      totalReferrals: 5,
      totalEarnings: 75,
    });
  });

  it("preserves the real marketplace margin calculation in production", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.ENABLE_MOCK_DEMO_ROUTES;

    await expect(
      caller("user").marketplace.calculateMargin({
        costPrice: 10,
        sellingPrice: 20,
      })
    ).resolves.toEqual({ margin: 50, profit: 10, warning: null });
  });
});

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
  // The gated mock routers (marketplace/spinner/referral/design/marketing)
  // were deleted Dec 24, 2026 (PR packet P1 #7) — no client code called
  // them. What remains gated is the inline referrals/loyalty surface,
  // which must stay honestly not-configured.
  it("does not fake success or data in production by default", async () => {
    process.env.NODE_ENV = "production";
    delete process.env.ENABLE_MOCK_DEMO_ROUTES;
    const api = caller();

    await expectMockGated(api.referrals.generateCode());
    await expectMockGated(api.referrals.list());
    await expectMockGated(api.loyalty.getAccount());
    await expectMockGated(api.loyalty.addPoints({ customerId: 1, points: 10 }));
  });

  it("keeps production gated even if the demo flag is set", async () => {
    process.env.NODE_ENV = "production";
    process.env.ENABLE_MOCK_DEMO_ROUTES = "1";
    const api = caller();

    await expectMockGated(api.referrals.generateCode());
    await expectMockGated(api.loyalty.getAccount());
  });

  it("keeps non-production gated until the demo flag is explicit", async () => {
    process.env.NODE_ENV = "development";
    delete process.env.ENABLE_MOCK_DEMO_ROUTES;

    await expectMockGated(caller().referrals.list());
  });

  it("still reports not-configured in explicit non-production demo mode", async () => {
    process.env.NODE_ENV = "development";
    process.env.ENABLE_MOCK_DEMO_ROUTES = "1";
    const api = caller();

    // No fabricated codes/points even in demo mode: the gate opens, then
    // the procedure itself reports the program is not configured.
    await expect(api.referrals.generateCode()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "Referral program is not configured.",
    });
    await expect(api.loyalty.getAccount()).rejects.toMatchObject({
      code: "PRECONDITION_FAILED",
      message: "Loyalty program is not configured.",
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

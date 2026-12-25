import { describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { PERMISSIONS, can, roleForOpenId, roleLabel } from "@shared/roles";

function ctx(role: "user" | "management_admin" | "super_admin" | null): TrpcContext {
  return {
    user: role ? { id: 1, openId: `t-${role}`, email: null, name: role, loginMethod: "test", role, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() } : null,
    req: { protocol: "https", headers: {} } as TrpcContext["req"],
    res: { clearCookie: () => undefined } as unknown as TrpcContext["res"],
  } as TrpcContext;
}

describe("permission matrix", () => {
  it("developer can do everything; owner cannot do developer-only; customer nothing", () => {
    for (const p of PERMISSIONS) expect(can("super_admin", p)).toBe(true);
    expect(can("management_admin", "products.pricing")).toBe(true);
    expect(can("management_admin", "appearance.edit")).toBe(true);
    expect(can("management_admin", "modules.toggle")).toBe(true);
    expect(can("management_admin", "modules.credentials")).toBe(false);
    expect(can("management_admin", "diagnostics.view")).toBe(false);
    expect(can("management_admin", "danger.zone")).toBe(false);
    expect(can("user", "store.settings")).toBe(false);
    expect(can(null, "store.settings")).toBe(false);
  });
  it("labels and env assignment", () => {
    expect(roleLabel("management_admin")).toBe("Owner");
    expect(roleLabel("super_admin")).toBe("Developer");
    expect(roleForOpenId("r", { developerOpenId: "r", storeOwnerOpenId: "h" })).toBe("super_admin");
    expect(roleForOpenId("h", { developerOpenId: "r", storeOwnerOpenId: "h" })).toBe("management_admin");
    expect(roleForOpenId("r", { legacyOwnerOpenId: "r" })).toBe("super_admin");
    expect(roleForOpenId("x", { developerOpenId: "r" })).toBeNull();
    expect(roleForOpenId("", { developerOpenId: "" })).toBeNull();
  });
});

describe("server-side enforcement", () => {
  it("owner is forbidden from developer-only procedures", async () => {
    const owner = appRouter.createCaller(ctx("management_admin"));
    await expect(owner.ops.commandCenter()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(owner.payment.heldEvents()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(owner.payment.replayHeldEvents()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(owner.squareConnect.disconnect()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(owner.owner.products.delete({ id: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("owner cannot set module AUTO or flip payments kill switch", async () => {
    const owner = appRouter.createCaller(ctx("management_admin"));
    await expect(owner.plugins.setMode({ id: "customer_service", mode: "AUTO" })).rejects.toThrow(/Developer/);
    await expect(owner.ops.updateSettings({ paymentsKillSwitch: true })).rejects.toThrow(/Developer/);
  });
  it("customer and guest get no admin procedures", async () => {
    await expect(appRouter.createCaller(ctx("user")).owner.summary()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(appRouter.createCaller(ctx(null)).owner.summary()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

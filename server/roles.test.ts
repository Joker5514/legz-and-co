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
    // Audit High 5: held-event view/replay is owner-accessible (idempotent),
    // so it must not be FORBIDDEN for Heather (it may still refuse while paused).
    await expect(owner.payment.heldEvents()).resolves.toBeInstanceOf(Array);
    const replayErr: any = await owner.payment.replayHeldEvents({ confirm: true }).catch((e) => e);
    expect(replayErr?.code).not.toBe("FORBIDDEN");
    await expect(owner.squareConnect.disconnect()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(owner.owner.products.delete({ id: 1 })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
  it("owner cannot set module AUTO or flip payments kill switch", async () => {
    const owner = appRouter.createCaller(ctx("management_admin"));
    await expect(owner.plugins.setMode({ id: "customer_service", mode: "AUTO" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(owner.ops.updateSettings({ paymentsKillSwitch: true })).rejects.toThrow(/Developer/);
  });
  it("owner plugin status hides credential env names; developer sees them", async () => {
    const ownerStatus = await appRouter.createCaller(ctx("management_admin")).plugins.status();
    const design = ownerStatus.plugins.find((p) => p.id === "design_studio")!;
    expect(design.requiredEnv).toEqual([]);
    expect(design.missingEnv).toEqual([]);
    expect(JSON.stringify(ownerStatus)).not.toContain("IDEOGRAM_API_KEY");
    expect(JSON.stringify(ownerStatus)).not.toContain("RETELL_API_KEY");
    // Owner still sees mode/configured state and blog guidance.
    expect(design.providerConfigured).toBe(false);
    expect(ownerStatus.plugins.find((p) => p.id === "blog")!.credentialGuidance).toMatch(/No credentials/);
    const devStatus = await appRouter.createCaller(ctx("super_admin")).plugins.status();
    expect(devStatus.plugins.find((p) => p.id === "design_studio")!.requiredEnv).toContain("IDEOGRAM_API_KEY");
  });
  it("customer and guest get no admin procedures", async () => {
    await expect(appRouter.createCaller(ctx("user")).owner.summary()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(appRouter.createCaller(ctx(null)).owner.summary()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

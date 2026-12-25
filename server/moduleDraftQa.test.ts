import { afterAll, describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { addOutreach, getSettings, listInbox } from "./opsStore";

/**
 * Lane-4 QA: customer-service / blog / outreach OFF-DRAFT-AUTO + role gates.
 * The ops channel modes (website/social/email/...) are the internal
 * customer-service + outreach automation switches, so they must obey the
 * same matrix as plugin modes (docs/ROLES.md): Owner OFF/DRAFT, Developer
 * AUTO; OFF blocks approve-send/publish; AUTO never auto-approves a post.
 */
function ctx(role: "user" | "management_admin" | "super_admin" | null): TrpcContext {
  return {
    user: role
      ? { id: 1, openId: `qa-${role}`, email: null, name: role, loginMethod: "test", role, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date() }
      : null,
    req: { protocol: "https", headers: {}, ip: "127.0.0.1" } as TrpcContext["req"],
    res: { clearCookie: () => undefined } as unknown as TrpcContext["res"],
  } as TrpcContext;
}
const owner = () => appRouter.createCaller(ctx("management_admin"));
const dev = () => appRouter.createCaller(ctx("super_admin"));
const guest = () => appRouter.createCaller(ctx(null));

afterAll(async () => {
  // Restore the fail-safe defaults other suites may share (in-memory store).
  await dev().ops.updateSettings({
    modes: { website: "draft", email: "draft", social: "draft" },
  });
});

describe("channel AUTO is Developer-only (same as module AUTO)", () => {
  it("owner cannot set any channel to auto, but can use off/draft", async () => {
    await expect(owner().ops.updateSettings({ modes: { website: "auto" } }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(owner().ops.updateSettings({ modes: { social: "auto" } }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await owner().ops.updateSettings({ modes: { website: "draft" } });
    expect((await getSettings()).modes.website).toBe("draft");
  });

  it("unknown channel keys are rejected instead of persisted", async () => {
    await expect(dev().ops.updateSettings({ modes: { not_a_channel: "auto" } as any }))
      .rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect((await getSettings()).modes.not_a_channel).toBeUndefined();
  });

  it("guest/customer cannot change modes at all", async () => {
    await expect(guest().ops.updateSettings({ modes: { website: "off" } }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(appRouter.createCaller(ctx("user")).ops.updateSettings({ modes: { website: "off" } }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("outreach/social: AUTO never auto-approves; OFF blocks publish", () => {
  it("social drafts stay pending_approval even in AUTO", async () => {
    await dev().ops.updateSettings({ modes: { social: "auto" } });
    const created: any[] = await dev().ops.socialGenerate({
      topic: "QA draft gate", platforms: ["facebook"],
    });
    expect(created).toHaveLength(1);
    expect(created[0].status).toBe("pending_approval");
    await dev().ops.updateSettings({ modes: { social: "draft" } });
  });

  it("OFF blocks social generate, publish-now and publish-due", async () => {
    await dev().ops.updateSettings({ modes: { social: "off" } });
    await expect(dev().ops.socialGenerate({ topic: "QA off", platforms: ["facebook"] }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(dev().ops.socialApprove({ id: 1, publishNow: true }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await expect(dev().ops.socialPublishDue())
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await dev().ops.updateSettings({ modes: { social: "draft" } });
  });
});

describe("customer-service/outreach: OFF blocks approve-send", () => {
  it("inbox approve-send is blocked while the channel is off", async () => {
    const r: any = await guest().ops.chat({
      sessionId: "qa-session-0001", message: "What sizes do you have?",
    });
    expect(r.held).toBe(true); // DRAFT default: holding reply, draft for owner
    const inboxId = (await listInbox(5))[0].id;
    expect(inboxId).toBeTruthy();
    await owner().ops.updateSettings({ modes: { website: "off" } });
    await expect(owner().ops.inboxApprove({ id: inboxId }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await owner().ops.updateSettings({ modes: { website: "draft" } });
    // DRAFT + human approval may proceed (no sender id -> queued, never fake-sent).
    const sent: any = await owner().ops.inboxApprove({ id: inboxId });
    expect(sent.status).toBe("queued_not_connected");
  });

  it("outreach approve-send is blocked while its channel is off", async () => {
    const draft = await addOutreach({
      kind: "review_request", channel: "email",
      contact: "qa@example.test", body: "QA draft — must not send while off",
    });
    await owner().ops.updateSettings({ modes: { email: "off" } });
    await expect(owner().ops.outreachApprove({ id: draft.id }))
      .rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
    await owner().ops.updateSettings({ modes: { email: "draft" } });
    await owner().ops.outreachDismiss({ id: draft.id });
  });
});

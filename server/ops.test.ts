import { describe, expect, it } from "vitest";
import { createHmac } from "crypto";
import { classifyIntent, answerFromKb, answerWithAi } from "./customerService";
import { verifyMetaSignature, verifyTwilioSignature, normalizeMetaPayload, gateReply, sendChannelMessage } from "./channels";
import { generateDrafts, buildPublishRequest, publishPost } from "./social";
import { twimlGreeting, twimlAnswer, isBusinessHours } from "./voice";
import { connectionStatus } from "./connections";

describe("customer service core", () => {
  it("classifies intents", () => {
    expect(classifyIntent("Where is my order #12?")).toBe("order_status");
    expect(classifyIntent("How much is a custom tee?")).toBe("custom_design");
    expect(classifyIntent("I want a refund")).toBe("refund");
    expect(classifyIntent("Let me talk to a human")).toBe("human");
    expect(classifyIntent("What sizes do you have?")).toBe("sizing");
  });
  it("answers shipping from KB without inventing", () => {
    const a = answerFromKb("How much is shipping and how long?");
    expect(a.escalate).toBe(false);
    // No invented fees: owner-confirmed settings text is injected by
    // opsStore.getKb; the static KB only says fees are shown at checkout.
    expect(a.reply).not.toMatch(/\$\d/);
    expect(a.reply).toContain("shown at checkout");
  });
  it("escalates refunds/complaints/human, never promises refund", () => {
    for (const msg of ["I want my money back", "This is terrible, it arrived damaged", "Talk to the owner"]) {
      const a = answerFromKb(msg);
      expect(a.escalate).toBe(true);
      expect(a.reply.toLowerCase()).not.toContain("refund approved");
    }
  });
  it("escalates unknown low-confidence questions", () => {
    const a = answerFromKb("Do you sponsor little league teams in another state?");
    expect(a.escalate).toBe(true);
  });
  it("pricing only from catalog", () => {
    const a = answerFromKb("How much does it cost?", { products: [{ id: 1, name: "Crown Tee", basePrice: "30.00" }] });
    expect(a.reply).toContain("Crown Tee");
    expect(a.reply).toContain("$30.00");
  });
  it("works offline with no LLM key", async () => {
    const a = await answerWithAi("What is your return policy?", { env: {} as NodeJS.ProcessEnv });
    expect(a.source).toBe("kb");
    expect(a.reply.length).toBeGreaterThan(20);
  });
});

describe("webhook signatures", () => {
  it("verifies Meta x-hub-signature-256", () => {
    const body = JSON.stringify({ object: "page", entry: [] });
    const sig = "sha256=" + createHmac("sha256", "appsecret").update(body).digest("hex");
    expect(verifyMetaSignature(body, sig, "appsecret")).toBe(true);
    expect(verifyMetaSignature(body, sig, "wrong")).toBe(false);
    expect(verifyMetaSignature(body, undefined, "appsecret")).toBe(false);
    expect(verifyMetaSignature(body, sig, undefined)).toBe(false);
  });
  it("verifies Twilio signature", () => {
    const url = "https://example.com/api/voice/incoming";
    const params = { CallSid: "CA1", From: "+12515550100" };
    const data = url + "CallSidCA1From+12515550100";
    const sig = createHmac("sha1", "authtoken").update(data).digest("base64");
    expect(verifyTwilioSignature(url, params, sig, "authtoken")).toBe(true);
    expect(verifyTwilioSignature(url, params, sig, "wrong")).toBe(false);
  });
  it("normalizes Meta messenger + instagram payloads, skips echoes", () => {
    const msgs = normalizeMetaPayload({ object: "instagram", entry: [{ messaging: [
      { sender: { id: "1" }, message: { mid: "m1", text: "hi" } },
      { sender: { id: "2" }, message: { mid: "m2", text: "echo", is_echo: true } },
    ] }] });
    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toMatchObject({ channel: "instagram", body: "hi", externalId: "m1" });
  });
});

describe("mode gating", () => {
  it("DRAFT never sends, AUTO holds escalations, OFF silent", () => {
    expect(gateReply("draft", false)).toBe("draft");
    expect(gateReply("auto", false)).toBe("send");
    expect(gateReply("auto", true)).toBe("draft");
    expect(gateReply("off", false)).toBe("none");
  });
  it("missing tokens queue, never fake sent", async () => {
    const r = await sendChannelMessage("messenger", "123", "hi", {} as NodeJS.ProcessEnv);
    expect(r.status).toBe("queued_not_connected");
    const s = await sendChannelMessage("sms", "+12515550100", "hi", {} as NodeJS.ProcessEnv);
    expect(s.status).toBe("queued_not_connected");
  });
});

describe("social", () => {
  it("generates per-platform drafts with length limits", () => {
    const drafts = generateDrafts({ topic: "New drop", productName: "Crown Tee", price: "30.00" });
    expect(drafts.map((d) => d.platform)).toContain("tiktok");
    expect(drafts.find((d) => d.platform === "x")!.content.length).toBeLessThanOrEqual(240);
  });
  it("builds payload shapes", () => {
    const env = { META_PAGE_ID: "111", INSTAGRAM_ACCOUNT_ID: "222" } as NodeJS.ProcessEnv;
    const fb = buildPublishRequest({ platform: "facebook", content: "hi", hashtags: "#x", linkUrl: "https://example.com" }, env);
    expect(fb.url).toContain("/111/feed");
    expect(fb.body).toMatchObject({ link: "https://example.com" });
    const x = buildPublishRequest({ platform: "x", content: "hello", hashtags: "" }, env);
    expect(x.url).toBe("https://api.x.com/2/tweets");
    const tt = buildPublishRequest({ platform: "tiktok", content: "vid", hashtags: "", imageUrl: "https://example.com/v.mp4" }, env);
    expect(tt.body.source_info.source).toBe("PULL_FROM_URL");
    expect(tt.body.post_info.privacy_level).toBe("SELF_ONLY"); // unaudited-safe default
  });
  it("unconnected platforms queue instead of publishing", async () => {
    const r = await publishPost({ platform: "facebook", content: "hi", hashtags: "" }, {} as NodeJS.ProcessEnv);
    expect(r.status).toBe("queued_not_connected");
    const y = await publishPost({ platform: "youtube", content: "hi", hashtags: "" }, {} as NodeJS.ProcessEnv);
    expect(y.status).toBe("queued_not_connected");
  });
});

describe("voice TwiML", () => {
  it("greeting gathers speech", () => {
    const t = twimlGreeting({});
    expect(t).toContain("<Gather");
    expect(t).toContain('input="speech"');
    expect(t).toContain("Legz and Co");
  });
  it("escalation transfers when number set, voicemail otherwise", () => {
    expect(twimlAnswer("Sorry.", { escalate: true, transferNumber: "+12515550100" })).toContain("<Dial>+12515550100</Dial>");
    expect(twimlAnswer("Sorry.", { escalate: true })).toContain("/api/voice/voicemail");
  });
  it("escapes XML in replies", () => {
    expect(twimlAnswer("A & B <test>", {})).toContain("A &amp; B &lt;test&gt;");
  });
  it("business hours check", () => {
    // 2026-12-12 15:00 UTC = 09:00 CST
    expect(isBusinessHours(new Date("2026-12-12T15:30:00Z"), "09:00", "18:00", "America/Chicago")).toBe(true);
    expect(isBusinessHours(new Date("2026-12-12T06:00:00Z"), "09:00", "18:00", "America/Chicago")).toBe(false);
  });
});

describe("plug-in connection slots", () => {
  it("all slots open and harmless with no credentials", () => {
    const slots = connectionStatus({});
    expect(slots.length).toBeGreaterThanOrEqual(12);
    for (const s of slots) expect(["ready_to_plug_in", "manual"]).toContain(s.status);
    const x = slots.find((s) => s.id === "x")!;
    expect(x.missingEnv).toEqual(["X_ACCESS_TOKEN"]);
    expect(x.suggestedHandle).toBe("@LegzAndCo");
  });
  it("plugging in env flips a slot to connected, values never exposed", () => {
    const slots = connectionStatus({ X_ACCESS_TOKEN: "secret-value" } as NodeJS.ProcessEnv);
    const x = slots.find((s) => s.id === "x")!;
    expect(x.status).toBe("connected");
    expect(JSON.stringify(slots)).not.toContain("secret-value");
  });
});

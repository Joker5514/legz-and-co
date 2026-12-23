import { describe, expect, it } from "vitest";
import {
  handoffDecision, FailureTracker, paymentsKillSwitchEnv, receiptStatusFromSend,
  filterReceipts, consentSignal, isStaleCart, abandonedCartDraft, reviewRequestDraft,
  lowStockAlerts, canAdvanceProduction, EMPTY_CHECKLIST, kbDraftFromEscalation,
  connectionHealth, validateReview, averageRating,
} from "./phase4";
import { answerFromKb } from "./customerService";
import { resolvePaymentMode } from "./pricing";
import { DEFAULT_SETTINGS } from "./opsStore";
import { connectionStatus } from "./connections";

describe("human handoff", () => {
  it("hands off on human/refund/legal/complaint/discount/distress", () => {
    expect(handoffDecision("Let me talk to a human").reason).toBe("human_request");
    expect(handoffDecision("I want a refund").reason).toBe("refund");
    expect(handoffDecision("My lawyer will call you").reason).toBe("legal");
    expect(handoffDecision("This arrived damaged, terrible").reason).toBe("complaint");
    expect(handoffDecision("Can I get a discount?").reason).toBe("discount");
    expect(handoffDecision("I'm panicking, this is for a funeral").reason).toBe("distress");
    expect(handoffDecision("What sizes do you have?").handoff).toBe(false);
  });
  it("hands off after 2 unanswered turns and on low confidence", () => {
    expect(handoffDecision("hello?", { priorFailures: 2 }).reason).toBe("repeated_failure");
    expect(handoffDecision("hello?", { priorFailures: 1 }).handoff).toBe(false);
    expect(handoffDecision("???", { confidence: 0.3 }).reason).toBe("low_confidence");
    const t = new FailureTracker();
    expect(t.record("s", true)).toBe(1);
    expect(t.record("s", true)).toBe(2);
    expect(t.record("s", false)).toBe(0);
  });
  it("CS core escalates distress/legal/repeated without inventing policy", () => {
    const d = answerFromKb("I'm devastated, please help me");
    expect(d.escalate).toBe(true);
    expect(d.escalationReason).toContain("HANDOFF:distress");
    const r = answerFromKb("What sizes?", { priorFailures: 2 });
    expect(r.escalate).toBe(true);
    expect(r.escalationReason).toContain("repeated_failure");
    expect(r.reply).not.toContain("$");
  });
});

describe("payments kill switch", () => {
  const squareEnv = { PAYMENT_MODE: "square", SQUARE_ACCESS_TOKEN: "x", SQUARE_LOCATION_ID: "y",
    SQUARE_WEBHOOK_SIGNATURE_KEY: "k", SQUARE_WEBHOOK_NOTIFICATION_URL: "https://legz.example/api/webhooks/square" } as NodeJS.ProcessEnv;
  it("env switch forces demo even with credentials", () => {
    expect(resolvePaymentMode(squareEnv)).toBe("square");
    expect(resolvePaymentMode({ ...squareEnv, PAYMENTS_KILL_SWITCH: "1" })).toBe("demo");
    expect(paymentsKillSwitchEnv({ PAYMENTS_KILL_SWITCH: "on" } as NodeJS.ProcessEnv)).toBe(true);
    expect(paymentsKillSwitchEnv({} as NodeJS.ProcessEnv)).toBe(false);
  });
  it("owner setting forces demo; default off", () => {
    expect(resolvePaymentMode(squareEnv, true)).toBe("demo");
    expect(DEFAULT_SETTINGS.paymentsKillSwitch).toBe(false);
  });
});

describe("receipts", () => {
  it("never upgrades provider status", () => {
    expect(receiptStatusFromSend("sent")).toBe("sent");
    expect(receiptStatusFromSend("published")).toBe("sent");
    expect(receiptStatusFromSend("queued_not_connected")).toBe("not_connected");
    expect(receiptStatusFromSend("failed")).toBe("failed");
    expect(receiptStatusFromSend("whatever")).toBe("queued");
  });
  it("filters by channel/status/kind", () => {
    const rows = [
      { channel: "sms", status: "sent", kind: "sms" },
      { channel: "x", status: "not_connected", kind: "social_post" },
    ];
    expect(filterReceipts(rows, { status: "not_connected" })).toHaveLength(1);
    expect(filterReceipts(rows, { channel: "sms" })).toHaveLength(1);
    expect(filterReceipts(rows)).toHaveLength(2);
  });
});

describe("consent / opt-out", () => {
  it("detects STOP family and START", () => {
    for (const m of ["STOP", "stop.", "Unsubscribe", "opt out", "remove me"])
      expect(consentSignal(m)).toBe("opt_out");
    expect(consentSignal("START")).toBe("opt_in");
    expect(consentSignal("Please stop by the shop")).toBeNull();
    expect(consentSignal("Where is my order?")).toBeNull();
  });
});

describe("draft-approve defaults + plug-in slots hold", () => {
  it("social/inbox channels default draft; slots empty without env", () => {
    for (const ch of ["email", "messenger", "instagram", "whatsapp", "sms", "tiktok", "x", "social"])
      expect(DEFAULT_SETTINGS.modes[ch]).toBe("draft");
    const slots = connectionStatus({} as NodeJS.ProcessEnv);
    expect(slots.find((s) => s.id === "x")?.status).toBe("ready_to_plug_in");
    expect(slots.find((s) => s.id === "youtube")?.status).toBe("manual");
    expect(slots.every((s) => s.status !== "connected")).toBe(true);
  });
  it("health: configured / not_connected / manual / error, no secrets", () => {
    const health = connectionHealth(connectionStatus({ X_ACCESS_TOKEN: "secret-value" } as NodeJS.ProcessEnv), { x: "API 401" });
    expect(health.find((h) => h.id === "x")?.health).toBe("error");
    expect(health.find((h) => h.id === "facebook")?.health).toBe("not_connected");
    expect(health.find((h) => h.id === "youtube")?.health).toBe("manual");
    expect(JSON.stringify(health)).not.toContain("secret-value");
  });
});

describe("legwork features", () => {
  it("stale cart detection + draft mentions opt-out", () => {
    const old = { cartId: 1, customerId: 2, itemNames: ["Crown Tee"], updatedAt: new Date(Date.now() - 48 * 3600_000), status: "active" };
    expect(isStaleCart(old)).toBe(true);
    expect(isStaleCart({ ...old, updatedAt: new Date() })).toBe(false);
    expect(isStaleCart({ ...old, status: "converted" })).toBe(false);
    expect(abandonedCartDraft(old)).toContain("STOP");
  });
  it("review request links to /reviews", () => {
    expect(reviewRequestDraft({ orderId: 7, orderNumber: "L-7" })).toContain("/reviews");
  });
  it("low stock alerts sorted, null stock ignored", () => {
    const alerts = lowStockAlerts([
      { productName: "A", variantName: "M", stock: 3 },
      { productName: "B", variantName: "L", stock: 0 },
      { productName: "C", variantName: "S", stock: null },
      { productName: "D", variantName: "XL", stock: 50 },
    ]);
    expect(alerts.map((a) => a.productName)).toEqual(["B", "A"]);
  });
  it("production: artwork checks gate approval/printing", () => {
    expect(canAdvanceProduction("received", EMPTY_CHECKLIST)).toMatchObject({ ok: true, next: "artwork_check" });
    expect(canAdvanceProduction("artwork_check", EMPTY_CHECKLIST).ok).toBe(false);
    const checked = { artworkResolutionOk: true, transparencyOk: true, placementOk: true, garmentPulled: false };
    expect(canAdvanceProduction("artwork_check", checked)).toMatchObject({ ok: true, next: "approved" });
    expect(canAdvanceProduction("approved", checked).ok).toBe(false); // garment not pulled
    expect(canAdvanceProduction("approved", { ...checked, garmentPulled: true })).toMatchObject({ ok: true, next: "printing" });
    expect(canAdvanceProduction("shipped", checked).ok).toBe(false);
  });
  it("escalation FAQ draft starts disabled (owner approves)", () => {
    const d = kbDraftFromEscalation({ subject: "[email] Bulk quote?", customerMessage: "Bulk pricing?", ownerResolution: "10+ shirts: owner quotes." });
    expect(d.enabled).toBe(false);
    expect(d.slug).toContain("faq-");
    expect(d.body).toContain("owner quotes");
  });
});

describe("verified reviews", () => {
  it("validates rating/length, flags links + profanity for owner", () => {
    expect(validateReview({ rating: 5, body: "Great print quality, fast turnaround!" }).ok).toBe(true);
    expect(validateReview({ rating: 6, body: "Great print quality, fast turnaround!" }).ok).toBe(false);
    expect(validateReview({ rating: 5, body: "short" }).ok).toBe(false);
    const spam = validateReview({ rating: 5, body: "Visit www.example.com for cheap stuff now" });
    expect(spam.flags).toContain("contains_link");
    const prof = validateReview({ rating: 1, body: "This shit took forever to arrive honestly" });
    expect(prof.ok).toBe(true); // flagged, not auto-published or auto-rejected
    expect(prof.flags).toContain("profanity");
  });
  it("average counts approved only; empty state is null/0 (no fake reviews)", () => {
    expect(averageRating([])).toEqual({ average: null, count: 0 });
    expect(averageRating([
      { rating: 5, status: "approved" }, { rating: 3, status: "approved" },
      { rating: 1, status: "pending" }, { rating: 1, status: "rejected" },
    ])).toEqual({ average: 4, count: 2 });
  });
});

/**
 * Phase 4 owner-legwork logic (pure, testable): human handoff triggers,
 * payments kill switch, outbound receipts, consent/opt-out, abandoned-cart
 * + review-request drafts, low-stock alerts, production checklist,
 * escalation-to-FAQ drafts, connection health. Nothing here sends, posts,
 * calls, or charges — callers gate everything through draft-approve and
 * missing credentials stay queued/not-connected, never faked.
 */
import { BRAND } from "@shared/brand";

// ---------- Human handoff ----------
export type HandoffReason =
  | "human_request" | "complaint" | "refund" | "legal" | "discount"
  | "distress" | "low_confidence" | "repeated_failure" | "ai_off";

export interface HandoffDecision { handoff: boolean; reason?: HandoffReason; detail?: string }

const DISTRESS = /\b(panic|panicking|emergency|urgent|desperate|crying|devastated|heartbroken|funeral|hospital|grieving|please help me|i'?m (so )?(upset|stressed|overwhelmed))\b/i;
const LEGAL = /\b(lawyer|attorney|legal|sue|lawsuit|court|bbb|better business|chargeback|dispute (the )?charge|report you)\b/i;
const HUMAN = /\b(human|real person|talk to (someone|a person|the owner)|owner|manager|call me|representative|agent)\b/i;
const REFUND = /\b(refund|money back)\b/i;
const COMPLAINT = /\b(angry|furious|terrible|awful|worst|scam|rip ?off|never (arrived|received|got)|damaged|misprint|wrong (item|order|size sent)|broken|complaint)\b/i;
const DISCOUNT = /\b(discount|coupon|promo|deal|free|waive|exception|price match|cheaper)\b/i;

/**
 * Decide handoff BEFORE the AI improvises. `priorFailures` = consecutive
 * unanswered/low-confidence turns already seen in this session/call.
 */
export function handoffDecision(
  message: string,
  opts: { priorFailures?: number; confidence?: number } = {},
): HandoffDecision {
  if (DISTRESS.test(message)) return { handoff: true, reason: "distress", detail: "Caller/customer distress keywords" };
  if (LEGAL.test(message)) return { handoff: true, reason: "legal", detail: "Legal/chargeback language — owner only" };
  if (HUMAN.test(message)) return { handoff: true, reason: "human_request", detail: "Customer asked for a human" };
  if (REFUND.test(message)) return { handoff: true, reason: "refund", detail: "Refund request — owner decision required" };
  if (COMPLAINT.test(message)) return { handoff: true, reason: "complaint", detail: "Complaint — owner handles personally" };
  if (DISCOUNT.test(message)) return { handoff: true, reason: "discount", detail: "Discount/exception request — owner decision required" };
  if ((opts.priorFailures ?? 0) >= 2)
    return { handoff: true, reason: "repeated_failure", detail: `${opts.priorFailures} unanswered turns in a row` };
  if (opts.confidence !== undefined && opts.confidence < 0.5)
    return { handoff: true, reason: "low_confidence", detail: "Low confidence — outside knowledge base" };
  return { handoff: false };
}

export const HANDOFF_REPLY =
  "I want this handled right, so I'm handing you to the owner with everything you've shared — no guessing on prices or policies from me. They'll follow up during business hours. Leave the best phone or email if you haven't already.";

/** Consecutive-failure tracker per session/call. In-memory by design. */
export class FailureTracker {
  private counts = new Map<string, number>();
  record(key: string, failed: boolean): number {
    const next = failed ? (this.counts.get(key) ?? 0) + 1 : 0;
    if (next === 0) this.counts.delete(key); else this.counts.set(key, next);
    return next;
  }
  get(key: string): number { return this.counts.get(key) ?? 0; }
  clear(key: string) { this.counts.delete(key); }
}

// ---------- Payments kill switch ----------
/** Env kill switch: PAYMENTS_KILL_SWITCH=1/true/on. Default OFF. */
export function paymentsKillSwitchEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(1|true|on|yes)$/i.test((env.PAYMENTS_KILL_SWITCH ?? "").trim());
}
export const PAYMENTS_PAUSED_MESSAGE =
  "Payments are paused right now — your order is recorded and the owner will follow up to complete checkout. No charge was made.";

// ---------- Outbound receipts ----------
export type ReceiptStatus = "sent" | "queued" | "not_connected" | "failed" | "blocked_opt_out" | "held" | "draft";
export interface ReceiptInput {
  kind: string; // social_post | inbox_reply | sms | email | phone_call | square_checkout | square_refund | square_webhook | outreach
  channel: string;
  target?: string;
  status: ReceiptStatus;
  providerId?: string;
  actor: "ai" | "owner" | "system";
  relatedType?: string;
  relatedId?: number;
  detail?: string;
}
/** Map provider send/publish results to receipt statuses — never upgrade. */
export function receiptStatusFromSend(status: string): ReceiptStatus {
  if (status === "sent" || status === "published") return "sent";
  if (status === "queued_not_connected") return "not_connected";
  if (status === "failed") return "failed";
  return "queued";
}
export function filterReceipts<T extends { channel: string; status: string; kind: string }>(
  rows: T[], f: { channel?: string; status?: string; kind?: string } = {},
): T[] {
  return rows.filter((r) =>
    (!f.channel || r.channel === f.channel) &&
    (!f.status || r.status === f.status) &&
    (!f.kind || r.kind === f.kind));
}

// ---------- Consent / opt-out ----------
export type ConsentSignal = "opt_out" | "opt_in" | null;
/** STOP-family for SMS/WhatsApp; unsubscribe for email. Exact-ish match. */
export function consentSignal(message: string): ConsentSignal {
  const t = message.trim().toLowerCase().replace(/[.!]+$/, "");
  if (/^(stop|stopall|unsubscribe|cancel|end|quit|opt ?out|remove me|do not (text|message|email) me)$/.test(t)) return "opt_out";
  if (/^(start|unstop|opt ?in|subscribe)$/.test(t)) return "opt_in";
  if (/\bunsubscribe\b/.test(t) && t.length < 80) return "opt_out";
  return null;
}
export const OPT_OUT_CONFIRMATION =
  "You're opted out — we won't send marketing messages to this contact again. Reply START to opt back in. (Order updates for an order you placed may still be sent.)";
export const OPT_IN_CONFIRMATION = "You're opted back in. Reply STOP anytime to opt out.";
/** Channels where marketing opt-out must block outbound drafts/sends. */
export const CONSENT_CHANNELS = ["sms", "whatsapp", "email"];

// ---------- Abandoned cart / review drafts ----------
export interface StaleCart { cartId: number; customerId: number; contact?: string; channel?: string; itemNames: string[]; updatedAt: Date | string; status?: string }
export function isStaleCart(cart: StaleCart, now = new Date(), staleHours = 24): boolean {
  if (cart.status && cart.status !== "active") return false;
  return now.getTime() - new Date(cart.updatedAt).getTime() >= staleHours * 3600_000;
}
export function abandonedCartDraft(cart: StaleCart): string {
  const items = cart.itemNames.length ? cart.itemNames.slice(0, 3).join(", ") : "your custom pieces";
  return `Hey! You left ${items} in your cart at ${BRAND.name}. Want us to finish it up for you? Reply here and we'll help — no pressure. Reply STOP to opt out.`;
}
export interface DeliveredOrder { orderId: number; orderNumber?: string; contact?: string; channel?: string; deliveredAt?: Date | string | null; status?: string }
export function reviewRequestDraft(order: DeliveredOrder): string {
  return `Thanks for ordering from ${BRAND.name}${order.orderNumber ? ` (order ${order.orderNumber})` : ""}! If you love it, a quick review at ${reviewPageUrl()} (you will need your order number + checkout email) means the world to a small shop. Anything not right? Reply here and the owner will make it right. Reply STOP to opt out.`;
}

// ---------- Low stock ----------
export interface VariantStock { productName: string; variantName: string; stock: number | null }
export function lowStockAlerts(variants: VariantStock[], threshold = 5): VariantStock[] {
  return variants.filter((v) => v.stock !== null && v.stock <= threshold)
    .sort((a, b) => (a.stock ?? 0) - (b.stock ?? 0));
}

// ---------- Production queue ----------
export const PRODUCTION_STAGES = [
  "received", "artwork_check", "approved", "printing", "qc", "shipped",
] as const;
export type ProductionStage = (typeof PRODUCTION_STAGES)[number];
export interface ProductionChecklist {
  artworkResolutionOk: boolean; transparencyOk: boolean; placementOk: boolean;
  garmentPulled: boolean; printMethod?: string;
}
export const EMPTY_CHECKLIST: ProductionChecklist = {
  artworkResolutionOk: false, transparencyOk: false, placementOk: false, garmentPulled: false,
};
/** A job may advance one stage at a time; printing requires artwork checks. */
export function canAdvanceProduction(
  stage: ProductionStage, checklist: ProductionChecklist,
): { ok: boolean; next?: ProductionStage; reason?: string } {
  const i = PRODUCTION_STAGES.indexOf(stage);
  if (i < 0) return { ok: false, reason: `Unknown stage ${stage}` };
  if (stage === "shipped") return { ok: false, reason: "Already shipped" };
  const next = PRODUCTION_STAGES[i + 1];
  if (next === "approved" || next === "printing") {
    const missing = [
      !checklist.artworkResolutionOk && "artwork resolution",
      !checklist.transparencyOk && "transparency",
      !checklist.placementOk && "placement",
    ].filter(Boolean);
    if (missing.length) return { ok: false, reason: `Artwork check incomplete: ${missing.join(", ")}` };
  }
  if (next === "printing" && !checklist.garmentPulled)
    return { ok: false, reason: "Garment not pulled yet" };
  return { ok: true, next };
}

// ---------- Escalation -> FAQ draft ----------
export function kbDraftFromEscalation(input: {
  subject: string; customerMessage: string; ownerResolution: string;
}): { slug: string; category: string; title: string; body: string; enabled: false } {
  const title = input.subject.replace(/^\[[^\]]+\]\s*/, "").slice(0, 120) || "Owner FAQ";
  const slug = "faq-" + title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  return {
    slug, category: "faq", title, enabled: false, // owner approves before live
    body: `Q: ${input.customerMessage.slice(0, 500)}\nA: ${input.ownerResolution.slice(0, 2000)}`,
  };
}

// ---------- Connection health ----------
export type HealthStatus = "configured" | "not_connected" | "manual" | "error";
export function connectionHealth(
  slots: Array<{ id: string; label: string; status: string; missingEnv: string[] }>,
  recentErrors: Record<string, string> = {},
): Array<{ id: string; label: string; health: HealthStatus; missingEnv: string[]; lastError?: string }> {
  return slots.map((s) => ({
    id: s.id, label: s.label, missingEnv: s.missingEnv,
    health: recentErrors[s.id] ? "error"
      : s.status === "connected" ? "configured"
      : s.status === "manual" ? "manual" : "not_connected",
    lastError: recentErrors[s.id],
  }));
}

// ---------- Verified reviews ----------
export interface ReviewInput { rating: number; title?: string; body: string; displayName?: string }
const PROFANITY = /\b(fuck|shit|bitch|asshole|bastard|dick|pussy|cunt|nigger|faggot)\b/i;
/** Spam/abuse checks: flags go to the owner; nothing auto-publishes. */
export function validateReview(input: ReviewInput): { ok: boolean; errors: string[]; flags: string[] } {
  const errors: string[] = []; const flags: string[] = [];
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) errors.push("Rating must be 1-5 stars");
  const body = (input.body ?? "").trim();
  if (body.length < 10) errors.push("Review is too short (10+ characters)");
  if (body.length > 2000) errors.push("Review is too long (2000 characters max)");
  if ((input.title ?? "").length > 120) errors.push("Title too long (120 max)");
  if (/(https?:\/\/|www\.)/i.test(body + " " + (input.title ?? ""))) flags.push("contains_link");
  if (PROFANITY.test(body + " " + (input.title ?? ""))) flags.push("profanity");
  if (/(.)\1{9,}/.test(body)) flags.push("repeated_chars");
  if (body.split(/\s+/).filter((w) => w.length > 2).length < 3) flags.push("very_short");
  return { ok: errors.length === 0, errors, flags };
}
export function averageRating(reviews: Array<{ rating: number; status: string }>): { average: number | null; count: number } {
  const approved = reviews.filter((r) => r.status === "approved");
  if (!approved.length) return { average: null, count: 0 };
  return { average: Math.round((approved.reduce((s, r) => s + r.rating, 0) / approved.length) * 10) / 10, count: approved.length };
}
/** Review-request drafts link to the public reviews page. */
export function reviewPageUrl(env: NodeJS.ProcessEnv = process.env): string {
  const base = (env.PUBLIC_BASE_URL || env.VITE_FRONTEND_URL || "").replace(/\/$/, "");
  return base ? `${base}/reviews` : "/reviews";
}

/**
 * Phase 2: public AI chat + owner/operator command center (admin-gated).
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { publicProcedure, adminProcedure, developerProcedure, router } from "../_core/trpc";
import { answerWithAi, dailyDigest } from "../customerService";
import { gateReply, sendChannelMessage } from "../channels";
import { generateDrafts, publishPost, PLATFORMS } from "../social";
import {
  getSettings, saveSettings, getKb, upsertKb, recordConversation, addInbox,
  listInbox, updateInbox, listCalls, listNotifications, markNotificationRead,
  createEscalationTicket, listTickets, updateTicket, addPost, listPosts,
  updatePost, lookupOrder, todayStats, notifyOwner, persistence,
  addReceipt, listReceipts, recordOptOut, isOptedOut, listOptOuts,
  addOutreach, listOutreach, updateOutreach, listProduction, upsertProduction,
  legworkData, listReviews, addReview, updateReview, verifyReviewOrder, findInboxByExternalId,
  type OpsSettings,
} from "../opsStore";
import {
  FailureTracker, consentSignal, OPT_OUT_CONFIRMATION, OPT_IN_CONFIRMATION,
  CONSENT_CHANNELS, receiptStatusFromSend, isStaleCart, abandonedCartDraft,
  reviewRequestDraft, lowStockAlerts, canAdvanceProduction, EMPTY_CHECKLIST,
  kbDraftFromEscalation, connectionHealth, validateReview, averageRating,
  paymentsKillSwitchEnv, type ProductionStage,
} from "../phase4";

const failures = new FailureTracker();
import { getProducts, getOrCreateCustomer } from "../db";
import { resolvePaymentMode } from "../pricing";
import { connectionStatus } from "../connections";
import { deactivateOutstandingPaymentLinks, isPaymentsPaused, replayHeldSquareEvents } from "../payments";

// Rate limits for public AI (in-memory, per process; move to DB/Redis when
// running more than one instance - see PR notes, M1).
const hits = new Map<string, { count: number; reset: number }>();
const MAX_BUCKETS = 50_000;
let lastSweep = 0;
export function rateLimited(key: string, limit = 30, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  // Sweep expired buckets at most once a second (not a full scan per request).
  if (hits.size > MAX_BUCKETS && now - lastSweep > 1000) {
    lastSweep = now;
    hits.forEach((v, k) => { if (now > v.reset) hits.delete(k); });
  }
  const h = hits.get(key);
  // Hard bound: never allocate past the cap; a new key fails closed.
  if (!h && hits.size >= MAX_BUCKETS) return true;
  if (!h || now > h.reset) { hits.set(key, { count: 1, reset: now + windowMs }); return false; }
  h.count += 1;
  return h.count > limit;
}
function positiveIntEnv(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}
/**
 * M1: three buckets - per IP+session, per IP (rotating session ids no longer
 * bypass it), and a global daily cap on AI chat calls.
 */
export function chatRateLimited(ip: string, sessionId: string): boolean {
  // IP bucket first: a limited caller cannot allocate new per-session buckets.
  // TODO(owner): behind a proxy/load balancer set Express "trust proxy" so req.ip is the visitor, and tune AI_CHAT_IP_LIMIT for shared (NAT/office) addresses.
  if (rateLimited("ip:" + ip, positiveIntEnv("AI_CHAT_IP_LIMIT", 60))) return true;
  if (rateLimited("s:" + ip + ":" + sessionId, 30)) return true;
  return rateLimited("global", positiveIntEnv("AI_CHAT_DAILY_CAP", 2000), 24 * 60 * 60 * 1000);
}
export function resetRateLimitsForTests() { hits.clear(); }

/** Shown on the website while the website channel is in DRAFT or OFF (H5). */
export const WEBSITE_HOLDING_REPLY =
  "Thanks for your message. The owner reviews website chats and will follow up. If you'd like a reply, include your email or phone number.";

/** Channels whose OFF/DRAFT/AUTO mode governs internal CS + outreach. */
export const CHANNEL_MODE_KEYS = [
  "website", "email", "messenger", "instagram", "whatsapp",
  "sms", "tiktok", "x", "phone", "social",
] as const;

/**
 * OFF means off: a human approve tap must not send/publish on a channel
 * that is switched OFF. DRAFT + approval is the intended send path;
 * AUTO is Developer-only (enforced in updateSettings, docs/ROLES.md).
 */
async function assertChannelNotOff(channel: string): Promise<void> {
  const settings = await getSettings();
  if ((settings.modes[channel] ?? "draft") === "off") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `The ${channel} channel is OFF, so nothing was sent or published. Switch it to DRAFT first, then approve.`,
    });
  }
}

async function catalog() {
  try { return (await getProducts(20, 0)) as any[]; } catch { return []; }
}

export async function handleCustomerMessage(input: {
  channel: string; sessionId: string; message: string;
  senderId?: string; senderName?: string; externalId?: string;
  orderRef?: string; email?: string; customerId?: number;
}) {
  // M3: a redelivered provider message (same externalId) is a no-op, before any AI call or send.
  if (input.externalId) {
    const prior = await findInboxByExternalId(input.externalId);
    if (prior) {
      return { intent: (prior.intent ?? "other") as any, reply: prior.aiReply ?? "", confidence: 1, escalate: false,
        source: "kb" as const, ticketId: prior.ticketId ?? undefined, inboxId: prior.id, gate: "none" as const,
        sendStatus: "duplicate", mode: "draft" as const, customerReply: WEBSITE_HOLDING_REPLY, duplicate: true };
    }
  }
  // Per-sender rate limit (audit High): a single sender on any channel
  // (webhook, email, voice transcript) cannot drive unbounded AI calls,
  // inbox rows, tickets or outbound sends. Over-limit messages are
  // recorded once as rate-limited and never reach the AI or a send.
  const senderKey = input.senderId ?? input.sessionId;
  if (rateLimited("sender:" + input.channel + ":" + senderKey, positiveIntEnv("AI_SENDER_PER_10MIN", 30))) {
    const record = await addInbox({ channel: input.channel, externalId: input.externalId,
      senderId: input.senderId, senderName: input.senderName, body: input.message,
      direction: "inbound", intent: "other", aiReply: "", status: "rate_limited" });
    return { intent: "other" as const, reply: "", confidence: 1, escalate: false,
      source: "kb" as const, ticketId: undefined, inboxId: record.id, gate: "none" as const,
      sendStatus: "rate_limited", mode: "draft" as const,
      customerReply: "You're sending messages a little fast — give it a minute and try again, or leave your number and the owner will follow up." };
  }
  const settings = await getSettings();
  const mode = settings.modes[input.channel] ?? "draft";
  // Phase 4 consent: STOP/unsubscribe honored immediately, before AI.
  const consent = CONSENT_CHANNELS.includes(input.channel) ? consentSignal(input.message) : null;
  if (consent && input.senderId) {
    await recordOptOut(input.channel, input.senderId, consent === "opt_out");
    const reply = consent === "opt_out" ? OPT_OUT_CONFIRMATION : OPT_IN_CONFIRMATION;
    const sent = mode === "off" ? { status: "queued_not_connected" as const }
      : await sendChannelMessage(input.channel, input.senderId, reply);
    await addReceipt({ kind: "inbox_reply", channel: input.channel, target: input.senderId,
      status: receiptStatusFromSend(sent.status), actor: "system", detail: consent });
    const record = await addInbox({ channel: input.channel, externalId: input.externalId,
      senderId: input.senderId, senderName: input.senderName, body: input.message,
      direction: "inbound", intent: consent, aiReply: reply, status: "resolved" });
    return { intent: "other" as const, reply, confidence: 1, escalate: false, source: "kb" as const,
      ticketId: undefined, inboxId: record.id, gate: "send" as const, sendStatus: sent.status, mode, customerReply: reply };
  }
  const kb = await getKb();
  const products = await catalog();
  const order = input.orderRef && input.email ? await lookupOrder(input.orderRef, input.email) : undefined;
  const priorFailures = failures.get(input.sessionId);
  const answer = settings.aiEnabled
    ? await answerWithAi(input.message, { kb, products, order, priorFailures })
    : { intent: "human" as const, reply: "Thanks for reaching out — the owner will reply during business hours.", confidence: 1, escalate: true, escalationReason: "AI kill switch off", source: "escalation" as const };

  failures.record(input.sessionId, answer.escalate || answer.confidence < 0.5);
  let ticketId: number | undefined;
  if (answer.escalate) {
    ticketId = await createEscalationTicket(
      `[${input.channel}] ${answer.escalationReason ?? "Escalation"}`,
      `Customer: ${input.message}\nAI reply: ${answer.reply}\nHandoff context: channel=${input.channel} session=${input.sessionId} intent=${answer.intent} confidence=${answer.confidence} priorFailures=${priorFailures}`, answer.intent, input.customerId);
    await notifyOwner("escalation", `Escalation (${input.channel}): ${answer.escalationReason ?? answer.intent}`,
      input.message.slice(0, 300), "ticket", ticketId);
  }
  const conversationId = await recordConversation(input.sessionId, input.channel, answer.intent, answer.escalate, ticketId);
  // H5: the website goes through the same OFF/DRAFT/AUTO gate as every channel.
  const gate = gateReply(mode, answer.escalate);
  let sendStatus = "draft";
  if (gate === "send" && input.channel !== "website" && input.senderId) {
    if (CONSENT_CHANNELS.includes(input.channel) && await isOptedOut(input.channel, input.senderId)) {
      sendStatus = "blocked_opt_out";
      await addReceipt({ kind: "inbox_reply", channel: input.channel, target: input.senderId,
        status: "blocked_opt_out", actor: "ai", relatedType: "ticket", relatedId: ticketId });
    } else {
      const sent = await sendChannelMessage(input.channel, input.senderId, answer.reply);
      sendStatus = sent.status;
      await addReceipt({ kind: input.channel === "sms" ? "sms" : input.channel === "email" ? "email" : "inbox_reply",
        channel: input.channel, target: input.senderId, status: receiptStatusFromSend(sent.status),
        providerId: (sent as any).providerId, actor: "ai", relatedType: "ticket", relatedId: ticketId, detail: sent.detail });
    }
  } else if (gate === "send") sendStatus = "sent";
  else if (gate === "none") sendStatus = "new";

  const record = await addInbox({
    channel: input.channel, externalId: input.externalId, conversationId,
    senderId: input.senderId, senderName: input.senderName, body: input.message,
    direction: "inbound", intent: answer.intent, aiReply: answer.reply,
    status: answer.escalate ? "escalated" : gate === "draft" ? "awaiting_approval" : sendStatus,
    ticketId,
  });
  // What the customer sees right now. Only AUTO ("send") shows the AI's answer;
  // deterministic escalation/handoff text is safe to show in any mode.
  const customerReply = gate === "send" || answer.source === "escalation" ? answer.reply : WEBSITE_HOLDING_REPLY;
  return { ...answer, ticketId, inboxId: record.id, gate, sendStatus, mode, customerReply };
}

export const opsRouter = router({
  // ---- Public website chat widget ----
  chat: publicProcedure
    .input(z.object({
      sessionId: z.string().min(8).max(128),
      message: z.string().min(1).max(1000),
      orderRef: z.string().max(64).optional(),
      email: z.string().email().max(320).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const ip = (ctx.req as any)?.ip ?? "unknown";
      if (chatRateLimited(ip, input.sessionId))
        return { reply: "You're sending messages a little fast — give it a minute and try again, or leave your number and the owner will follow up.", intent: "other", escalate: false, rateLimited: true };
      let customerId: number | undefined;
      if (ctx.user) { try { customerId = (await getOrCreateCustomer(ctx.user.id))?.id; } catch { /* guest */ } }
      const r = await handleCustomerMessage({ channel: "website", sessionId: input.sessionId, message: input.message, orderRef: input.orderRef, email: input.email, customerId });
      return { reply: r.customerReply, intent: r.intent, escalate: r.escalate, ticketId: r.ticketId, rateLimited: false, held: r.gate !== "send" };
    }),

  // ---- Owner command center ----
  commandCenter: developerProcedure.query(async () => {
    const [settings, inbox, posts, calls, tickets, notifications, stats, persist,
      receipts, outreach, production, optOuts, reviews, legwork] = await Promise.all([
      getSettings(), listInbox(100), listPosts(100), listCalls(20), listTickets(50), listNotifications(20), todayStats(), persistence(),
      listReceipts(100), listOutreach(100), listProduction(100), listOptOuts(50), listReviews(100), legworkData(),
    ]);
    const recentErrors: Record<string, string> = {};
    for (const r of receipts) if (r.status === "failed") recentErrors[r.channel] = r.detail ?? "send failed";
    const lowStock = lowStockAlerts(legwork.variants as any);
    const paymentsPaused = await isPaymentsPaused();
    const awaiting = inbox.filter((m) => m.status === "awaiting_approval");
    const escalations = tickets.filter((t) => t.status === "open" || t.status === "in_progress");
    const postsAwaiting = posts.filter((p) => p.status === "pending_approval" || p.status === "draft");
    const decisions = [
      ...escalations.slice(0, 5).map((t) => `Ticket: ${t.subject}`),
      ...(awaiting.length ? [`Approve ${awaiting.length} AI reply draft(s)`] : []),
      ...(postsAwaiting.length ? [`Approve ${postsAwaiting.length} social post(s)`] : []),
    ];
    return {
      persistence: persist, paymentMode: resolvePaymentMode(process.env, paymentsPaused),
      paymentsPaused, settings, connections: connectionStatus(),
      health: connectionHealth(connectionStatus(), recentErrors),
      receipts, outreach, production, optOuts, reviews, lowStock,
      reviewSummary: averageRating(reviews as any),
      stats, inbox, posts, calls, tickets, notifications,
      counts: { awaiting: awaiting.length, escalations: escalations.length, postsAwaiting: postsAwaiting.length },
      digest: dailyDigest({
        date: new Date().toLocaleDateString("en-US"), ordersToday: stats.ordersToday,
        revenueToday: stats.revenueToday, paymentMode: resolvePaymentMode(process.env, paymentsPaused),
        openTickets: escalations.length, escalations: escalations.length,
        inboxAwaiting: awaiting.length, postsAwaiting: postsAwaiting.length,
        callsToday: calls.filter((c) => new Date(c.createdAt).toDateString() === new Date().toDateString()).length,
        decisions,
      }),
    };
  }),

  updateSettings: adminProcedure
    .input(z.object({
      aiEnabled: z.boolean().optional(),
      modes: z.record(z.string(), z.enum(["off", "draft", "auto"])).optional(),
      businessHours: z.object({ start: z.string(), end: z.string(), timezone: z.string() }).optional(),
      ownerNotifyEmail: z.string().max(320).optional(),
      digestEnabled: z.boolean().optional(),
      paymentsKillSwitch: z.boolean().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      if (input.paymentsKillSwitch !== undefined && ctx.user.role !== "super_admin") throw new Error("Only the Developer login can change the payments kill switch.");
      // Same matrix as plugin modes (docs/ROLES.md): Owner OFF/DRAFT,
      // Developer AUTO. Channel AUTO is automation, so it is not an
      // Owner bypass around plugins.setMode's AUTO gate.
      for (const [channel, mode] of Object.entries(input.modes ?? {})) {
        if (!(CHANNEL_MODE_KEYS as readonly string[]).includes(channel)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: `Unknown channel mode key: ${channel}` });
        }
        if (mode === "auto" && ctx.user.role !== "super_admin") {
          throw new TRPCError({ code: "FORBIDDEN", message: "Only the Developer login can set a channel to AUTO. Owner can use OFF or DRAFT." });
        }
      }
      const current = await getSettings();
      const next: OpsSettings = { ...current, ...input, modes: { ...current.modes, ...(input.modes ?? {}) } };
      const saved = await saveSettings(next);
      // Audit High 3: engaging the kill switch deactivates outstanding
      // payment links so old Square URLs cannot keep taking money.
      let paymentLinks = null;
      if (input.paymentsKillSwitch === true && !current.paymentsKillSwitch) {
        paymentLinks = await deactivateOutstandingPaymentLinks({ reason: "store_paused" }).catch(() => null);
      }
      // C1: lifting the payments kill switch replays the Square events held meanwhile.
      let replay: { replayed: number; failed: number; outcomes: Record<string, number> } | { error: string } | null = null;
      if (current.paymentsKillSwitch && input.paymentsKillSwitch === false && !paymentsKillSwitchEnv()) {
        try { replay = await replayHeldSquareEvents(); }
        catch (err) { replay = { error: String((err as Error)?.message ?? err) }; }
      }
      return { ...saved, replay, paymentLinks };
    }),

  inboxApprove: adminProcedure
    .input(z.object({ id: z.number(), editedReply: z.string().max(2000).optional() }))
    .mutation(async ({ input }) => {
      const inbox = await listInbox(200);
      const msg = inbox.find((m) => m.id === input.id);
      if (!msg) throw new Error("Message not found");
      if (!["pending", "pending_approval", "awaiting_approval", "draft", "open", "new"].includes(msg.status ?? "pending"))
        return { status: msg.status, detail: "Already handled — not sent again" };
      await assertChannelNotOff(msg.channel);
      const text = input.editedReply || msg.aiReply || "";
      if (!text) throw new Error("No reply to send");
      if (msg.senderId && CONSENT_CHANNELS.includes(msg.channel) && await isOptedOut(msg.channel, msg.senderId)) {
        await addReceipt({ kind: "inbox_reply", channel: msg.channel, target: msg.senderId,
          status: "blocked_opt_out", actor: "owner", relatedType: "inbox", relatedId: input.id });
        await updateInbox(input.id, { aiReply: text, status: "blocked_opt_out" });
        return { status: "blocked_opt_out" as const, detail: "Contact opted out — not sent" };
      }
      const sent = msg.senderId
        ? await sendChannelMessage(msg.channel, msg.senderId, text)
        : { status: "queued_not_connected" as const, detail: "No sender id on record" };
      await addReceipt({ kind: msg.channel === "sms" ? "sms" : msg.channel === "email" ? "email" : "inbox_reply",
        channel: msg.channel, target: msg.senderId, status: receiptStatusFromSend(sent.status),
        providerId: (sent as any).providerId, actor: "owner", relatedType: "inbox", relatedId: input.id, detail: sent.detail });
      await updateInbox(input.id, { aiReply: text, status: sent.status === "sent" ? "sent" : sent.status });
      return sent;
    }),
  inboxDismiss: adminProcedure.input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => { await updateInbox(input.id, { status: "resolved" }); return { success: true }; }),

  ticketUpdate: adminProcedure
    .input(z.object({ id: z.number(), status: z.enum(["open", "in_progress", "waiting_customer", "resolved", "closed"]) }))
    .mutation(async ({ input }) => { await updateTicket(input.id, input.status); return { success: true }; }),

  notificationRead: adminProcedure.input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => { await markNotificationRead(input.id); return { success: true }; }),

  kbList: adminProcedure.query(async () => getKb()),
  kbUpsert: adminProcedure
    .input(z.object({ slug: z.string().min(1).max(100), category: z.string().max(100), title: z.string().min(1).max(255), body: z.string().min(1).max(5000), enabled: z.boolean().optional() }))
    .mutation(async ({ input }) => upsertKb(input)),

  socialGenerate: adminProcedure
    .input(z.object({
      topic: z.string().min(1).max(500), productName: z.string().max(255).optional(),
      price: z.string().max(20).optional(), linkUrl: z.string().url().max(500).optional(),
      imageUrl: z.string().url().max(500).optional(),
      platforms: z.array(z.enum(PLATFORMS)).optional(),
      scheduledFor: z.string().datetime().optional(),
    }))
    .mutation(async ({ input }) => {
      const settings = await getSettings();
      const mode = settings.modes.social ?? "draft";
      await assertChannelNotOff("social");
      const drafts = generateDrafts(input);
      const created = [];
      for (const d of drafts) {
        const post = await addPost({
          platform: d.platform, content: d.content, hashtags: d.hashtags,
          linkUrl: d.linkUrl, imageUrl: d.imageUrl, mode,
          scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null,
          // Draft-approval gate in every mode (docs/PLUGINS.md outreach):
          // AUTO may schedule already-approved drafts, never approve its own.
          status: "pending_approval",
        });
        created.push(post);
      }
      return created;
    }),

  socialApprove: adminProcedure
    .input(z.object({ id: z.number(), publishNow: z.boolean().default(false), editedContent: z.string().max(3000).optional() }))
    .mutation(async ({ input }) => {
      if (input.publishNow) await assertChannelNotOff("social");
      const posts = await listPosts(200);
      const post = posts.find((p) => p.id === input.id);
      if (!post) throw new Error("Post not found");
      if (["published", "scheduled", "sent"].includes(post.status ?? ""))
        return { status: post.status, detail: "Already published/scheduled — not sent again" };
      const content = input.editedContent || post.content;
      if (!input.publishNow) { await updatePost(input.id, { content, status: "approved" }); return { status: "approved" }; }
      const result = await publishPost({ platform: post.platform, content, hashtags: post.hashtags ?? "", linkUrl: post.linkUrl, imageUrl: post.imageUrl });
      await addReceipt({ kind: "social_post", channel: post.platform, target: post.platform,
        status: receiptStatusFromSend(result.status), providerId: result.platformPostId,
        actor: "owner", relatedType: "social_post", relatedId: input.id, detail: result.detail });
      await updatePost(input.id, {
        content,
        status: result.status === "published" ? "published" : result.status === "failed" ? "failed" : "scheduled",
        platformPostId: result.platformPostId, errorMessage: result.detail,
        publishedAt: result.status === "published" ? new Date() : null,
      });
      return result;
    }),

  /** Publish approved posts whose schedule is due (call from cron/owner tap). */
  socialPublishDue: adminProcedure.mutation(async () => {
    await assertChannelNotOff("social");
    const posts = await listPosts(200);
    const now = Date.now();
    const due = posts.filter((p) => p.status === "approved" && (!p.scheduledFor || new Date(p.scheduledFor).getTime() <= now));
    const results = [];
    for (const post of due) {
      const result = await publishPost({ platform: post.platform, content: post.content, hashtags: post.hashtags ?? "", linkUrl: post.linkUrl, imageUrl: post.imageUrl });
      await addReceipt({ kind: "social_post", channel: post.platform, target: post.platform,
        status: receiptStatusFromSend(result.status), providerId: result.platformPostId,
        actor: "owner", relatedType: "social_post", relatedId: post.id, detail: result.detail });
      await updatePost(post.id, {
        status: result.status === "published" ? "published" : result.status === "failed" ? "failed" : "scheduled",
        platformPostId: result.platformPostId, errorMessage: result.detail,
        publishedAt: result.status === "published" ? new Date() : null,
      });
      results.push({ id: post.id, platform: post.platform, ...result });
    }
    return results;
  }),
  // ---- Phase 4 legwork: outreach drafts (abandoned cart / review request) ----
  outreachGenerate: adminProcedure.mutation(async () => {
    const legwork = await legworkData();
    const existing = await listOutreach(200);
    const seen = new Set(existing.map((o) => `${o.kind}:${o.relatedId}`));
    const created = [];
    for (const cart of legwork.staleCarts as any[]) {
      if (!isStaleCart(cart) || seen.has(`abandoned_cart:${cart.cartId}`)) continue;
      if (cart.contact && CONSENT_CHANNELS.includes(cart.channel ?? "email") &&
          await isOptedOut(cart.channel ?? "email", cart.contact)) continue;
      created.push(await addOutreach({ kind: "abandoned_cart", channel: cart.channel ?? "email",
        contact: cart.contact, body: abandonedCartDraft(cart), relatedType: "cart", relatedId: cart.cartId }));
    }
    for (const order of legwork.deliveredOrders as any[]) {
      if (seen.has(`review_request:${order.orderId}`)) continue;
      if (order.contact && CONSENT_CHANNELS.includes(order.channel ?? "email") &&
          await isOptedOut(order.channel ?? "email", order.contact)) continue;
      created.push(await addOutreach({ kind: "review_request", channel: order.channel ?? "email",
        contact: order.contact, body: reviewRequestDraft(order), relatedType: "order", relatedId: order.orderId }));
    }
    return { created: created.length, demo: legwork.demo };
  }),
  outreachApprove: adminProcedure
    .input(z.object({ id: z.number(), editedBody: z.string().max(2000).optional() }))
    .mutation(async ({ input }) => {
      const draft = (await listOutreach(200)).find((o) => o.id === input.id);
      if (!draft) throw new Error("Draft not found");
      if (!["pending", "pending_approval", "draft"].includes(draft.status ?? "pending"))
        return { status: draft.status, detail: "Already handled — not sent again" };
      const body = input.editedBody || draft.body;
      if (draft.kind === "kb_faq") {
        const meta = JSON.parse(draft.subject ?? "{}");
        await upsertKb({ slug: meta.slug, category: "faq", title: meta.title, body, enabled: true });
        await updateOutreach(input.id, { body, status: "approved" });
        await addReceipt({ kind: "outreach", channel: "website", status: "sent", actor: "owner",
          relatedType: "outreach", relatedId: input.id, detail: "KB FAQ published after owner approval" });
        return { status: "approved" };
      }
      await assertChannelNotOff(draft.channel);
      if (!draft.contact) {
        await updateOutreach(input.id, { body, status: "queued_not_connected" });
        await addReceipt({ kind: "outreach", channel: draft.channel, status: "not_connected",
          actor: "owner", relatedType: "outreach", relatedId: input.id, detail: "No contact on record" });
        return { status: "queued_not_connected" };
      }
      if (CONSENT_CHANNELS.includes(draft.channel) && await isOptedOut(draft.channel, draft.contact)) {
        await updateOutreach(input.id, { body, status: "blocked_opt_out" });
        await addReceipt({ kind: "outreach", channel: draft.channel, target: draft.contact,
          status: "blocked_opt_out", actor: "owner", relatedType: "outreach", relatedId: input.id });
        return { status: "blocked_opt_out" };
      }
      const sent = await sendChannelMessage(draft.channel, draft.contact, body);
      await addReceipt({ kind: "outreach", channel: draft.channel, target: draft.contact,
        status: receiptStatusFromSend(sent.status), providerId: (sent as any).providerId,
        actor: "owner", relatedType: "outreach", relatedId: input.id, detail: sent.detail });
      await updateOutreach(input.id, { body, status: sent.status === "sent" ? "sent" : sent.status });
      return sent;
    }),
  outreachDismiss: adminProcedure.input(z.object({ id: z.number() }))
    .mutation(async ({ input }) => { await updateOutreach(input.id, { status: "dismissed" }); return { success: true }; }),

  // ---- Phase 4 production queue ----
  productionUpdate: adminProcedure
    .input(z.object({
      orderId: z.number(),
      checklist: z.object({
        artworkResolutionOk: z.boolean(), transparencyOk: z.boolean(),
        placementOk: z.boolean(), garmentPulled: z.boolean(),
        printMethod: z.string().max(50).optional(),
      }).optional(),
      advance: z.boolean().default(false),
      notes: z.string().max(1000).optional(),
    }))
    .mutation(async ({ input }) => {
      const job = (await listProduction(200)).find((j) => j.orderId === input.orderId);
      const stage = (job?.stage ?? "received") as ProductionStage;
      const checklist = input.checklist ?? job?.checklist ?? EMPTY_CHECKLIST;
      let nextStage = stage;
      if (input.advance) {
        const check = canAdvanceProduction(stage, checklist);
        if (!check.ok) throw new Error(check.reason);
        nextStage = check.next!;
      }
      return upsertProduction(input.orderId, { stage: nextStage, checklist, notes: input.notes });
    }),

  /** Resolve an escalation and draft an FAQ entry (owner approves in outreach). */
  ticketResolveWithKb: adminProcedure
    .input(z.object({ id: z.number(), resolution: z.string().min(5).max(2000) }))
    .mutation(async ({ input }) => {
      const ticket = (await listTickets(200)).find((t) => t.id === input.id);
      if (!ticket) throw new Error("Ticket not found");
      await updateTicket(input.id, "resolved");
      const draft = kbDraftFromEscalation({
        subject: ticket.subject ?? "FAQ",
        customerMessage: String(ticket.description ?? "").slice(0, 500),
        ownerResolution: input.resolution,
      });
      const outreach = await addOutreach({ kind: "kb_faq", channel: "website",
        subject: JSON.stringify({ slug: draft.slug, title: draft.title }),
        body: draft.body, relatedType: "ticket", relatedId: input.id });
      return { success: true, kbDraftId: outreach.id, slug: draft.slug };
    }),

  // ---- Verified reviews (public page + owner moderation) ----
  reviewsPublic: publicProcedure.query(async () => {
    const all = await listReviews(200);
    const approved = all.filter((r) => r.status === "approved")
      .sort((a, b) => Number(b.featured ?? false) - Number(a.featured ?? false));
    return {
      reviews: approved.map((r) => ({
        id: r.id, rating: r.rating, title: r.title, body: r.body,
        displayName: r.displayName || "Verified customer",
        productId: r.productId, productName: r.productName, featured: !!r.featured,
        createdAt: r.createdAt,
      })),
      summary: averageRating(all as any),
    };
  }),
  reviewItems: publicProcedure
    .input(z.object({ orderRef: z.string().min(1).max(64), email: z.string().email().max(320) }))
    .mutation(async ({ input, ctx }) => {
      const ip = (ctx.req as any)?.ip ?? "unknown";
      if (rateLimited(`review:${ip}`, 10)) throw new Error("Too many attempts — try again in a few minutes.");
      const v = await verifyReviewOrder(input.orderRef, input.email);
      if (!v.ok) throw new Error(v.error);
      return { items: v.items };
    }),
  reviewSubmit: publicProcedure
    .input(z.object({
      orderRef: z.string().min(1).max(64), email: z.string().email().max(320),
      orderItemId: z.number().int().positive(),
      rating: z.number().int().min(1).max(5),
      title: z.string().max(120).optional(),
      body: z.string().min(10).max(2000),
      displayName: z.string().max(100).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      const ip = (ctx.req as any)?.ip ?? "unknown";
      if (rateLimited(`review:${ip}`, 10)) throw new Error("Too many attempts — try again in a few minutes.");
      const check = validateReview(input);
      if (!check.ok) throw new Error(check.errors.join("; "));
      const v = await verifyReviewOrder(input.orderRef, input.email, input.orderItemId);
      if (!v.ok) throw new Error(v.error);
      const review = await addReview({
        orderId: v.order.id, orderItemId: v.chosen.orderItemId, productId: v.chosen.productId,
        productName: v.chosen.productName, customerId: v.customerId,
        rating: input.rating, title: input.title, body: input.body.trim(),
        displayName: input.displayName?.trim() || "Verified customer",
        flags: check.flags.join(",") || null,
      });
      await notifyOwner("review", `New review awaiting approval (${input.rating}★${check.flags.length ? ", flags: " + check.flags.join(",") : ""})`,
        input.body.slice(0, 300), "review", review.id);
      return { success: true, status: "pending" as const,
        message: "Thanks! Your review is with the owner for approval and will appear once approved." };
    }),
  reviewModerate: adminProcedure
    .input(z.object({ id: z.number(), action: z.enum(["approve", "reject", "feature", "unfeature"]) }))
    .mutation(async ({ input }) => {
      const patch = input.action === "approve" ? { status: "approved" }
        : input.action === "reject" ? { status: "rejected", featured: false }
        : input.action === "feature" ? { status: "approved", featured: true }
        : { featured: false };
      await updateReview(input.id, patch);
      return { success: true, ...patch };
    }),

});

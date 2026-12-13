/**
 * Phase 2: public AI chat + owner/operator command center (admin-gated).
 */
import { z } from "zod";
import { publicProcedure, adminProcedure, router } from "../_core/trpc";
import { answerWithAi, dailyDigest } from "../customerService";
import { gateReply, sendChannelMessage } from "../channels";
import { generateDrafts, publishPost, PLATFORMS } from "../social";
import {
  getSettings, saveSettings, getKb, upsertKb, recordConversation, addInbox,
  listInbox, updateInbox, listCalls, listNotifications, markNotificationRead,
  createEscalationTicket, listTickets, updateTicket, addPost, listPosts,
  updatePost, lookupOrder, todayStats, notifyOwner, persistence,
  type OpsSettings,
} from "../opsStore";
import { getProducts, getOrCreateCustomer } from "../db";
import { resolvePaymentMode } from "../pricing";
import { connectionStatus } from "../connections";

// Simple per-session/IP rate limit for public AI (in-memory; Redis at scale)
const hits = new Map<string, { count: number; reset: number }>();
export function rateLimited(key: string, limit = 30, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  const h = hits.get(key);
  if (!h || now > h.reset) { hits.set(key, { count: 1, reset: now + windowMs }); return false; }
  h.count += 1;
  return h.count > limit;
}

async function catalog() {
  try { return (await getProducts(20, 0)) as any[]; } catch { return []; }
}

export async function handleCustomerMessage(input: {
  channel: string; sessionId: string; message: string;
  senderId?: string; senderName?: string; externalId?: string;
  orderRef?: string; email?: string; customerId?: number;
}) {
  const settings = await getSettings();
  const mode = settings.modes[input.channel] ?? "draft";
  const kb = await getKb();
  const products = await catalog();
  const order = input.orderRef && input.email ? await lookupOrder(input.orderRef, input.email) : undefined;
  const answer = settings.aiEnabled
    ? await answerWithAi(input.message, { kb, products, order })
    : { intent: "human" as const, reply: "Thanks for reaching out — the owner will reply during business hours.", confidence: 1, escalate: true, escalationReason: "AI kill switch off", source: "escalation" as const };

  let ticketId: number | undefined;
  if (answer.escalate) {
    ticketId = await createEscalationTicket(
      `[${input.channel}] ${answer.escalationReason ?? "Escalation"}`,
      `Customer: ${input.message}\nAI reply: ${answer.reply}`, answer.intent, input.customerId);
    await notifyOwner("escalation", `Escalation (${input.channel}): ${answer.escalationReason ?? answer.intent}`,
      input.message.slice(0, 300), "ticket", ticketId);
  }
  const conversationId = await recordConversation(input.sessionId, input.channel, answer.intent, answer.escalate, ticketId);
  const gate = input.channel === "website" ? "send" : gateReply(mode, answer.escalate);
  let sendStatus = "draft";
  if (gate === "send" && input.channel !== "website" && input.senderId) {
    const sent = await sendChannelMessage(input.channel, input.senderId, answer.reply);
    sendStatus = sent.status;
  } else if (gate === "send") sendStatus = "sent";
  else if (gate === "none") sendStatus = "new";

  const record = await addInbox({
    channel: input.channel, externalId: input.externalId, conversationId,
    senderId: input.senderId, senderName: input.senderName, body: input.message,
    direction: "inbound", intent: answer.intent, aiReply: answer.reply,
    status: answer.escalate ? "escalated" : gate === "draft" ? "awaiting_approval" : sendStatus,
    ticketId,
  });
  return { ...answer, ticketId, inboxId: record.id, gate, sendStatus, mode };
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
      if (rateLimited(`${ip}:${input.sessionId}`))
        return { reply: "You're sending messages a little fast — give it a minute and try again, or leave your number and the owner will follow up.", intent: "other", escalate: false, rateLimited: true };
      let customerId: number | undefined;
      if (ctx.user) { try { customerId = (await getOrCreateCustomer(ctx.user.id))?.id; } catch { /* guest */ } }
      const r = await handleCustomerMessage({ channel: "website", sessionId: input.sessionId, message: input.message, orderRef: input.orderRef, email: input.email, customerId });
      return { reply: r.reply, intent: r.intent, escalate: r.escalate, ticketId: r.ticketId, rateLimited: false };
    }),

  // ---- Owner command center ----
  commandCenter: adminProcedure.query(async () => {
    const [settings, inbox, posts, calls, tickets, notifications, stats, persist] = await Promise.all([
      getSettings(), listInbox(100), listPosts(100), listCalls(20), listTickets(50), listNotifications(20), todayStats(), persistence(),
    ]);
    const awaiting = inbox.filter((m) => m.status === "awaiting_approval");
    const escalations = tickets.filter((t) => t.status === "open" || t.status === "in_progress");
    const postsAwaiting = posts.filter((p) => p.status === "pending_approval" || p.status === "draft");
    const decisions = [
      ...escalations.slice(0, 5).map((t) => `Ticket: ${t.subject}`),
      ...(awaiting.length ? [`Approve ${awaiting.length} AI reply draft(s)`] : []),
      ...(postsAwaiting.length ? [`Approve ${postsAwaiting.length} social post(s)`] : []),
    ];
    return {
      persistence: persist, paymentMode: resolvePaymentMode(), settings, connections: connectionStatus(),
      stats, inbox, posts, calls, tickets, notifications,
      counts: { awaiting: awaiting.length, escalations: escalations.length, postsAwaiting: postsAwaiting.length },
      digest: dailyDigest({
        date: new Date().toLocaleDateString("en-US"), ordersToday: stats.ordersToday,
        revenueToday: stats.revenueToday, paymentMode: resolvePaymentMode(),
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
    }))
    .mutation(async ({ input }) => {
      const current = await getSettings();
      const next: OpsSettings = { ...current, ...input, modes: { ...current.modes, ...(input.modes ?? {}) } };
      return saveSettings(next);
    }),

  inboxApprove: adminProcedure
    .input(z.object({ id: z.number(), editedReply: z.string().max(2000).optional() }))
    .mutation(async ({ input }) => {
      const inbox = await listInbox(200);
      const msg = inbox.find((m) => m.id === input.id);
      if (!msg) throw new Error("Message not found");
      const text = input.editedReply || msg.aiReply || "";
      if (!text) throw new Error("No reply to send");
      const sent = msg.senderId
        ? await sendChannelMessage(msg.channel, msg.senderId, text)
        : { status: "queued_not_connected" as const, detail: "No sender id on record" };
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
      const drafts = generateDrafts(input);
      const created = [];
      for (const d of drafts) {
        const post = await addPost({
          platform: d.platform, content: d.content, hashtags: d.hashtags,
          linkUrl: d.linkUrl, imageUrl: d.imageUrl, mode,
          scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : null,
          status: mode === "auto" ? "approved" : "pending_approval",
        });
        created.push(post);
      }
      return created;
    }),

  socialApprove: adminProcedure
    .input(z.object({ id: z.number(), publishNow: z.boolean().default(false), editedContent: z.string().max(3000).optional() }))
    .mutation(async ({ input }) => {
      const posts = await listPosts(200);
      const post = posts.find((p) => p.id === input.id);
      if (!post) throw new Error("Post not found");
      const content = input.editedContent || post.content;
      if (!input.publishNow) { await updatePost(input.id, { content, status: "approved" }); return { status: "approved" }; }
      const result = await publishPost({ platform: post.platform, content, hashtags: post.hashtags ?? "", linkUrl: post.linkUrl, imageUrl: post.imageUrl });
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
    const posts = await listPosts(200);
    const now = Date.now();
    const due = posts.filter((p) => p.status === "approved" && (!p.scheduledFor || new Date(p.scheduledFor).getTime() <= now));
    const results = [];
    for (const post of due) {
      const result = await publishPost({ platform: post.platform, content: post.content, hashtags: post.hashtags ?? "", linkUrl: post.linkUrl, imageUrl: post.imageUrl });
      await updatePost(post.id, {
        status: result.status === "published" ? "published" : result.status === "failed" ? "failed" : "scheduled",
        platformPostId: result.platformPostId, errorMessage: result.detail,
        publishedAt: result.status === "published" ? new Date() : null,
      });
      results.push({ id: post.id, platform: post.platform, ...result });
    }
    return results;
  }),
});

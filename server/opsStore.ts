/**
 * Phase-2 ops store: DB-backed when DATABASE_URL + 0003 migration are in
 * place, in-memory demo otherwise (clearly labeled via `persistence`).
 * In-memory data resets on restart — never presented as durable.
 */
import { desc, eq } from "drizzle-orm";
import {
  csConversations, inboxMessages, callLogs, ownerNotifications, kbEntries,
  socialPosts, supportTickets, systemSettings, orders, users, customers,
} from "../drizzle/schema";
import { getDb } from "./db";
import { DEFAULT_KB, type KbEntry } from "./customerService";

export type Channel = "website" | "email" | "messenger" | "instagram" | "whatsapp" | "sms" | "tiktok" | "x" | "phone";
export type Mode = "off" | "draft" | "auto";
export interface OpsSettings {
  aiEnabled: boolean;
  modes: Record<string, Mode>; // per channel + "social"
  businessHours: { start: string; end: string; timezone: string };
  ownerNotifyEmail: string;
  digestEnabled: boolean;
}
export const DEFAULT_SETTINGS: OpsSettings = {
  aiEnabled: true,
  modes: { website: "auto", email: "draft", messenger: "draft", instagram: "draft", whatsapp: "draft", sms: "draft", tiktok: "draft", x: "draft", phone: "auto", social: "draft" },
  businessHours: { start: "09:00", end: "18:00", timezone: "America/Chicago" },
  ownerNotifyEmail: "",
  digestEnabled: true,
};

type Row = Record<string, any>;
const mem = {
  conversations: [] as Row[], inbox: [] as Row[], calls: [] as Row[],
  notifications: [] as Row[], kb: [] as KbEntry[], posts: [] as Row[],
  tickets: [] as Row[], settings: null as OpsSettings | null, seq: 1000,
};
const nextId = () => ++mem.seq;
let dbChecked = false; let dbOk = false;
export async function persistence(): Promise<"database" | "memory-demo"> {
  if (!dbChecked) {
    dbChecked = true;
    try { const db = await getDb(); if (db) { await db.select().from(csConversations).limit(1); dbOk = true; } }
    catch { dbOk = false; }
  }
  return dbOk ? "database" : "memory-demo";
}
async function db() { return (await persistence()) === "database" ? getDb() : null; }

export async function getSettings(): Promise<OpsSettings> {
  const d = await db();
  if (d) {
    const rows = await d.select().from(systemSettings).where(eq(systemSettings.key, "ops_settings")).limit(1);
    if (rows[0]?.value) { try { return { ...DEFAULT_SETTINGS, ...JSON.parse(rows[0].value) }; } catch { /* fall through */ } }
    return DEFAULT_SETTINGS;
  }
  return mem.settings ?? DEFAULT_SETTINGS;
}
export async function saveSettings(s: OpsSettings) {
  const d = await db();
  if (d) {
    const existing = await d.select().from(systemSettings).where(eq(systemSettings.key, "ops_settings")).limit(1);
    if (existing.length) await d.update(systemSettings).set({ value: JSON.stringify(s) }).where(eq(systemSettings.key, "ops_settings"));
    else await d.insert(systemSettings).values({ key: "ops_settings", value: JSON.stringify(s), type: "json" });
  } else mem.settings = s;
  return s;
}

export async function getKb(): Promise<KbEntry[]> {
  const d = await db();
  if (d) {
    const rows = await d.select().from(kbEntries);
    if (rows.length) return rows as KbEntry[];
    return DEFAULT_KB;
  }
  return mem.kb.length ? mem.kb : DEFAULT_KB;
}
export async function upsertKb(entry: KbEntry) {
  const d = await db();
  if (d) {
    const existing = await d.select().from(kbEntries).where(eq(kbEntries.slug, entry.slug)).limit(1);
    if (existing.length) await d.update(kbEntries).set({ title: entry.title, body: entry.body, category: entry.category, enabled: entry.enabled !== false }).where(eq(kbEntries.slug, entry.slug));
    else await d.insert(kbEntries).values({ slug: entry.slug, title: entry.title, body: entry.body, category: entry.category, enabled: entry.enabled !== false });
  } else {
    const base = mem.kb.length ? mem.kb : [...DEFAULT_KB];
    const i = base.findIndex((e) => e.slug === entry.slug);
    if (i >= 0) base[i] = entry; else base.push(entry);
    mem.kb = base;
  }
  return getKb();
}

export async function recordConversation(sessionId: string, channel: string, intent: string, escalated: boolean, ticketId?: number) {
  const d = await db();
  if (d) {
    const existing = await d.select().from(csConversations).where(eq(csConversations.sessionId, sessionId)).limit(1);
    if (existing.length) {
      await d.update(csConversations).set({ intent, escalated: escalated || !!existing[0].escalated, status: escalated ? "escalated" : existing[0].status, ticketId: ticketId ?? existing[0].ticketId }).where(eq(csConversations.sessionId, sessionId));
      return existing[0].id;
    }
    const r: any = await d.insert(csConversations).values({ sessionId, channel, intent, escalated, status: escalated ? "escalated" : "open", ticketId });
    return Number(r[0]?.insertId ?? 0);
  }
  let c = mem.conversations.find((x) => x.sessionId === sessionId);
  if (!c) { c = { id: nextId(), sessionId, channel, createdAt: new Date() }; mem.conversations.unshift(c); }
  Object.assign(c, { intent, escalated: escalated || c.escalated, status: escalated ? "escalated" : c.status ?? "open", ticketId: ticketId ?? c.ticketId, updatedAt: new Date() });
  return c.id as number;
}

export async function addInbox(row: Row): Promise<Row> {
  const d = await db();
  const values = { createdAt: new Date(), updatedAt: new Date(), ...row };
  if (d) {
    if (row.externalId) {
      const dup = await d.select().from(inboxMessages).where(eq(inboxMessages.externalId, row.externalId)).limit(1);
      if (dup.length) return dup[0] as Row;
    }
    const r: any = await d.insert(inboxMessages).values(values as any);
    return { id: Number(r[0]?.insertId ?? 0), ...values };
  }
  if (row.externalId) { const dup = mem.inbox.find((x) => x.externalId === row.externalId); if (dup) return dup; }
  const rec = { id: nextId(), ...values };
  mem.inbox.unshift(rec);
  return rec;
}
export async function listInbox(limit = 100): Promise<Row[]> {
  const d = await db();
  if (d) return d.select().from(inboxMessages).orderBy(desc(inboxMessages.createdAt)).limit(limit) as Promise<Row[]>;
  return mem.inbox.slice(0, limit);
}
export async function updateInbox(id: number, patch: Row) {
  const d = await db();
  if (d) await d.update(inboxMessages).set({ ...patch, updatedAt: new Date() } as any).where(eq(inboxMessages.id, id));
  else { const r = mem.inbox.find((x) => x.id === id); if (r) Object.assign(r, patch, { updatedAt: new Date() }); }
}

export async function addCall(row: Row): Promise<Row> {
  const d = await db();
  const values = { createdAt: new Date(), updatedAt: new Date(), ...row };
  if (d) {
    if (row.callSid) {
      const existing = await d.select().from(callLogs).where(eq(callLogs.callSid, row.callSid)).limit(1);
      if (existing.length) { await d.update(callLogs).set({ ...row, updatedAt: new Date() }).where(eq(callLogs.callSid, row.callSid)); return { ...existing[0], ...row }; }
    }
    const r: any = await d.insert(callLogs).values(values as any);
    return { id: Number(r[0]?.insertId ?? 0), ...values };
  }
  let c = row.callSid ? mem.calls.find((x) => x.callSid === row.callSid) : undefined;
  if (c) Object.assign(c, values); else { c = { id: nextId(), ...values }; mem.calls.unshift(c); }
  return c;
}
export async function listCalls(limit = 50): Promise<Row[]> {
  const d = await db();
  if (d) return d.select().from(callLogs).orderBy(desc(callLogs.createdAt)).limit(limit) as Promise<Row[]>;
  return mem.calls.slice(0, limit);
}

export async function notifyOwner(type: string, title: string, body?: string, relatedType?: string, relatedId?: number) {
  const d = await db();
  const values = { type, title, body, relatedType, relatedId, isRead: false, createdAt: new Date() };
  if (d) { const r: any = await d.insert(ownerNotifications).values(values as any); return { id: Number(r[0]?.insertId ?? 0), ...values }; }
  const rec = { id: nextId(), ...values }; mem.notifications.unshift(rec); return rec;
}
export async function listNotifications(limit = 50): Promise<Row[]> {
  const d = await db();
  if (d) return d.select().from(ownerNotifications).orderBy(desc(ownerNotifications.createdAt)).limit(limit) as Promise<Row[]>;
  return mem.notifications.slice(0, limit);
}
export async function markNotificationRead(id: number) {
  const d = await db();
  if (d) await d.update(ownerNotifications).set({ isRead: true }).where(eq(ownerNotifications.id, id));
  else { const n = mem.notifications.find((x) => x.id === id); if (n) n.isRead = true; }
}

/** Escalation ticket: real supportTickets row when a customer exists, else ops ticket record. */
export async function createEscalationTicket(subject: string, description: string, category: string, customerId?: number): Promise<number> {
  const d = await db();
  if (d && customerId) {
    const ticketNumber = `TKT-${Date.now()}`;
    const r: any = await d.insert(supportTickets).values({ customerId, ticketNumber, subject, description, category, priority: "high", status: "open", aiHandled: true, escalatedToHuman: true });
    return Number(r[0]?.insertId ?? 0);
  }
  const rec = { id: nextId(), subject, description, category, status: "open", priority: "high", escalatedToHuman: true, createdAt: new Date() };
  mem.tickets.unshift(rec);
  return rec.id;
}
export async function listTickets(limit = 50): Promise<Row[]> {
  const d = await db();
  const rows: Row[] = d
    ? await d.select().from(supportTickets).orderBy(desc(supportTickets.createdAt)).limit(limit) as Row[]
    : [];
  return [...mem.tickets, ...rows].slice(0, limit);
}
export async function updateTicket(id: number, status: string) {
  const d = await db();
  if (d) { try { await d.update(supportTickets).set({ status: status as any }).where(eq(supportTickets.id, id)); } catch { /* demo ticket */ } }
  const t = mem.tickets.find((x) => x.id === id); if (t) t.status = status;
}

export async function addPost(row: Row): Promise<Row> {
  const d = await db();
  const values = { createdAt: new Date(), updatedAt: new Date(), ...row };
  if (d) { const r: any = await d.insert(socialPosts).values(values as any); return { id: Number(r[0]?.insertId ?? 0), ...values }; }
  const rec = { id: nextId(), ...values }; mem.posts.unshift(rec); return rec;
}
export async function listPosts(limit = 100): Promise<Row[]> {
  const d = await db();
  if (d) return d.select().from(socialPosts).orderBy(desc(socialPosts.createdAt)).limit(limit) as Promise<Row[]>;
  return mem.posts.slice(0, limit);
}
export async function updatePost(id: number, patch: Row) {
  const d = await db();
  if (d) await d.update(socialPosts).set({ ...patch, updatedAt: new Date() } as any).where(eq(socialPosts.id, id));
  else { const p = mem.posts.find((x) => x.id === id); if (p) Object.assign(p, patch, { updatedAt: new Date() }); }
}

/** Order lookup with email verification (order id or orderNumber + checkout email). */
export async function lookupOrder(orderRef: string, email: string) {
  const d = await db();
  if (!d) return { found: false as const };
  const idNum = Number(orderRef.replace(/\D/g, ""));
  const rows = idNum
    ? await d.select().from(orders).where(eq(orders.id, idNum)).limit(1)
    : await d.select().from(orders).where(eq(orders.orderNumber, orderRef)).limit(1);
  if (!rows.length) return { found: false as const };
  const order = rows[0];
  const cust = await d.select().from(customers).where(eq(customers.id, order.customerId)).limit(1);
  if (!cust.length) return { found: false as const };
  const user = await d.select().from(users).where(eq(users.id, cust[0].userId)).limit(1);
  if (!user.length || (user[0].email ?? "").toLowerCase() !== email.trim().toLowerCase()) return { found: false as const };
  return { found: true as const, status: order.status ?? "pending", paymentStatus: order.paymentStatus ?? "unpaid", total: String(order.total) };
}

export async function todayStats() {
  const d = await db();
  if (!d) return { ordersToday: 0, revenueToday: "0.00", demo: true };
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const rows = await d.select().from(orders).orderBy(desc(orders.createdAt)).limit(500);
  const today = rows.filter((o) => o.createdAt && new Date(o.createdAt) >= start);
  const revenue = today.filter((o) => o.paymentStatus === "paid").reduce((s, o) => s + Number(o.total), 0);
  return { ordersToday: today.length, revenueToday: revenue.toFixed(2), demo: false };
}

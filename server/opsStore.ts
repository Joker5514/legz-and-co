/**
 * Phase-2 ops store: DB-backed when DATABASE_URL + 0003 migration are in
 * place, in-memory demo otherwise (clearly labeled via `persistence`).
 * In-memory data resets on restart — never presented as durable.
 */
import { safeError } from "./logRedact";
import { desc, eq, sql } from "drizzle-orm";
import {
  csConversations, inboxMessages, callLogs, ownerNotifications, kbEntries,
  socialPosts, supportTickets, systemSettings, orders, users, customers,
  outboundReceipts, contactOptOuts, outreachDrafts, productionJobs, productReviews,
  carts, cartItems, products, productVariants, orderItems,
} from "../drizzle/schema";
import { getDb } from "./db";
import { DEFAULT_KB, type KbEntry } from "./customerService";
import {
  DEFAULT_STORE_SETTINGS,
  OWNER_STORE_SETTINGS_KEY,
  parseStoreSettings,
  type StoreSettings,
} from "./storeSettings";

export type Channel = "website" | "email" | "messenger" | "instagram" | "whatsapp" | "sms" | "tiktok" | "x" | "phone";
export type Mode = "off" | "draft" | "auto";
export interface OpsSettings {
  aiEnabled: boolean;
  modes: Record<string, Mode>; // per channel + "social"
  businessHours: { start: string; end: string; timezone: string };
  ownerNotifyEmail: string;
  digestEnabled: boolean;
  /** Phase 4: owner payments kill switch (env PAYMENTS_KILL_SWITCH also forces). */
  paymentsKillSwitch: boolean;
  /**
   * Owner Simple Mode store rules, merged read-only from
   * systemSettings.owner_store_settings. The top-level aliases are the exact
   * shape Lane D switch-readiness reads; saveSettings strips them before
   * persisting ops_settings so the owner row stays the single source.
   */
  storeSettings?: StoreSettings;
  pickup?: StoreSettings["pickup"];
  delivery?: StoreSettings["delivery"];
  shipping?: StoreSettings["shipping"];
  turnaround?: StoreSettings["turnaround"];
  storeRulesConfirmed?: boolean;
}
export const DEFAULT_SETTINGS: OpsSettings = {
  aiEnabled: true,
  // H5: everything outbound starts in DRAFT (docs/transfer-handoff.md). The owner
  // opts a channel into AUTO explicitly from Settings.
  modes: { website: "draft", email: "draft", messenger: "draft", instagram: "draft", whatsapp: "draft", sms: "draft", tiktok: "draft", x: "draft", phone: "draft", social: "draft" },
  businessHours: { start: "09:00", end: "18:00", timezone: "America/Chicago" },
  ownerNotifyEmail: "",
  digestEnabled: true,
  paymentsKillSwitch: false,
};

type Row = Record<string, any>;
const mem = {
  conversations: [] as Row[], inbox: [] as Row[], calls: [] as Row[],
  notifications: [] as Row[], kb: [] as KbEntry[], posts: [] as Row[],
  tickets: [] as Row[], settings: null as OpsSettings | null, seq: 1000,
  receipts: [] as Row[], optOuts: [] as Row[], outreach: [] as Row[],
  production: [] as Row[], reviews: [] as Row[],
};
const nextId = () => ++mem.seq;
let dbCheckedAt = 0; let dbOk = false;
const PERSISTENCE_RECHECK_MS = 30_000;
/**
 * Split-brain guard (audit High): the old check ran once and cached
 * forever — a DB that was down at boot pinned the process to in-memory
 * demo state (writes silently lost, settings diverging from the DB
 * other paths read) even after the DB recovered, and vice versa.
 * Recheck periodically so the process converges back to the DB.
 */
export async function persistence(): Promise<"database" | "memory-demo"> {
  if (Date.now() - dbCheckedAt >= PERSISTENCE_RECHECK_MS) {
    dbCheckedAt = Date.now();
    try {
      const db = await getDb();
      if (db) { await db.select().from(csConversations).limit(1); dbOk = true; }
      else dbOk = false;
    } catch { dbOk = false; }
  }
  return dbOk ? "database" : "memory-demo";
}
/** True when a database is configured but currently unreachable. */
export async function databaseConfiguredButDown(): Promise<boolean> {
  return !!process.env.DATABASE_URL?.trim() && (await persistence()) !== "database";
}
async function db() { return (await persistence()) === "database" ? getDb() : null; }

function withStoreAliases(base: OpsSettings, store: StoreSettings): OpsSettings {
  return {
    ...base,
    storeSettings: store,
    pickup: store.pickup,
    delivery: store.delivery,
    shipping: store.shipping,
    turnaround: store.turnaround,
    storeRulesConfirmed: store.storeRulesConfirmed,
    ownerNotifyEmail: base.ownerNotifyEmail || store.ownerAlerts.email || "",
  };
}

export async function getSettings(): Promise<OpsSettings> {
  const d = await db();
  if (d) {
    let base = DEFAULT_SETTINGS;
    const rows = await d.select().from(systemSettings).where(eq(systemSettings.key, "ops_settings")).limit(1);
    if (rows[0]) {
      try {
        // A present but empty/null value is unreadable, not "use defaults".
        if (!rows[0].value || !rows[0].value.trim()) throw new Error("ops_settings row is empty");
        base = upgradeSettings(validateSavedSettings(JSON.parse(rows[0].value)));
      } catch (err) {
        // H9: corrupt settings must not silently resume payments or AUTO replies.
        console.error("[ops] ops_settings is unreadable - failing closed (payments paused, AI off)", safeError(err));
        base = { ...DEFAULT_SETTINGS, aiEnabled: false, paymentsKillSwitch: true };
      }
    }
    try {
      const storeRows = await d.select().from(systemSettings)
        .where(eq(systemSettings.key, OWNER_STORE_SETTINGS_KEY)).limit(1);
      if (!storeRows[0]) return withStoreAliases(base, DEFAULT_STORE_SETTINGS);
      if (!storeRows[0].value || !storeRows[0].value.trim()) {
        throw new Error("owner_store_settings row is empty");
      }
      return withStoreAliases(base, parseStoreSettings(JSON.parse(storeRows[0].value)));
    } catch (err) {
      console.error("[ops] owner_store_settings is unreadable - failing closed (payments paused, AI off)", safeError(err));
      return withStoreAliases(
        { ...base, aiEnabled: false, paymentsKillSwitch: true },
        DEFAULT_STORE_SETTINGS,
      );
    }
  }
  if (process.env.DATABASE_URL?.trim()) {
    // DB configured but unreachable: fail CLOSED (payments paused, AI
    // off). Serving demo defaults here split the brain — checkout read
    // "payments fine" from memory while the DB said otherwise.
    console.error("[ops] database configured but unreachable - failing closed (payments paused, AI off)");
    return withStoreAliases(
      { ...DEFAULT_SETTINGS, aiEnabled: false, paymentsKillSwitch: true },
      DEFAULT_STORE_SETTINGS,
    );
  }
  return withStoreAliases(mem.settings ?? DEFAULT_SETTINGS, DEFAULT_STORE_SETTINGS);
}
/**
 * Settings saved before settingsVersion 2 may carry the old AUTO defaults for
 * website/phone. Those are downgraded to DRAFT once; the owner re-enables AUTO
 * explicitly (H5). Anything saved through saveSettings is version 2.
 */
export const SETTINGS_VERSION = 2;
const MODES = new Set(["off", "draft", "auto"]);
/**
 * Type-check persisted settings. Anything malformed (an array, "false" as a
 * string, an unknown mode) throws so getSettings fails CLOSED (payments
 * paused, AI off) instead of letting a truthy string enable AI or payments.
 */
export function validateSavedSettings(saved: unknown): Record<string, any> {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("ops_settings is not an object");
  const s = saved as Record<string, any>;
  for (const k of ["aiEnabled", "digestEnabled", "paymentsKillSwitch"]) {
    if (k in s && typeof s[k] !== "boolean") throw new Error("ops_settings." + k + " is not a boolean");
  }
  if ("modes" in s) {
    if (!s.modes || typeof s.modes !== "object" || Array.isArray(s.modes)) throw new Error("ops_settings.modes is not an object");
    for (const [ch, m] of Object.entries(s.modes)) if (!MODES.has(m as string)) throw new Error("ops_settings.modes." + ch + " is invalid");
  }
  if ("ownerNotifyEmail" in s && typeof s.ownerNotifyEmail !== "string") throw new Error("ops_settings.ownerNotifyEmail is not a string");
  if ("businessHours" in s && (!s.businessHours || typeof s.businessHours !== "object" || Array.isArray(s.businessHours))) throw new Error("ops_settings.businessHours is not an object");
  return s;
}
export function upgradeSettings(saved: any): OpsSettings {
  const modes = { ...DEFAULT_SETTINGS.modes, ...(saved?.modes ?? {}) };
  if (saved?.settingsVersion !== SETTINGS_VERSION) {
    for (const ch of ["website", "phone"]) if (modes[ch] === "auto") modes[ch] = "draft";
  }
  return { ...DEFAULT_SETTINGS, ...saved, modes };
}
export async function saveSettings(input: OpsSettings) {
  // Store-rule aliases are merged on read from owner_store_settings; never
  // persist a second copy inside ops_settings where it could go stale.
  const {
    storeSettings: _storeSettings,
    pickup: _pickup,
    delivery: _delivery,
    shipping: _shipping,
    turnaround: _turnaround,
    storeRulesConfirmed: _storeRulesConfirmed,
    ...rest
  } = input;
  const s = { ...rest, settingsVersion: SETTINGS_VERSION } as OpsSettings;
  const d = await db();
  if (d) {
    // Atomic upsert on the unique key: the old select-then-write race
    // lost concurrent updates (e.g. kill switch vs channel mode).
    await d.insert(systemSettings)
      .values({ key: "ops_settings", value: JSON.stringify(s), type: "json" })
      .onDuplicateKeyUpdate({ set: { value: JSON.stringify(s) } });
  } else if (process.env.DATABASE_URL?.trim()) {
    // Never write settings to memory when a DB is configured: the write
    // would vanish on restart while the UI claimed it saved.
    throw new Error("Settings cannot be saved: database is unreachable. Nothing was changed.");
  } else mem.settings = s;
  return input.storeSettings ? withStoreAliases(s, input.storeSettings) : s;
}

async function withCurrentShipping(entries: KbEntry[]): Promise<KbEntry[]> {
  // Shipping wording always comes from owner-confirmed store settings so a
  // stored KB row can never quote stale or invented fees/tax.
  const { fulfillmentPolicyText } = await import("./pricing");
  const settings = (await getSettings()).storeSettings ?? DEFAULT_STORE_SETTINGS;
  const body =
    fulfillmentPolicyText(settings) +
    " You will get an order confirmation after checkout; tracking is shared once your order ships.";
  return entries.map((r) => (r.slug === "shipping" ? { ...r, body } : r));
}
export async function getKb(): Promise<KbEntry[]> {
  const d = await db();
  if (d) {
    const rows = await d.select().from(kbEntries);
    // Shipping wording always comes from server/pricing.ts so a stored row can
    // never quote stale thresholds.
    if (rows.length) return withCurrentShipping(rows as KbEntry[]);
    return withCurrentShipping(DEFAULT_KB);
  }
  return withCurrentShipping(mem.kb.length ? mem.kb : DEFAULT_KB);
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
export async function findInboxByExternalId(externalId: string): Promise<Row | null> {
  const d = await db();
  if (d) {
    const rows = await d.select().from(inboxMessages).where(eq(inboxMessages.externalId, externalId)).limit(1);
    return (rows[0] as Row) ?? null;
  }
  return mem.inbox.find((x) => x.externalId === externalId) ?? null;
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
  if (d) {
    // Guest escalations (no customer account) are persisted too; customerId is nullable.
    const ticketNumber = `TKT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const r: any = await d.insert(supportTickets).values({ customerId: customerId ?? null, ticketNumber, subject, description, category, priority: "high", status: "open", aiHandled: true, escalatedToHuman: true });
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

/**
 * Order lookup with contact verification for the AI assistant. Exact
 * order number (or a bare numeric id) plus the checkout/account email.
 * A mismatch and a missing order both return found:false.
 */
export async function lookupOrder(orderRef: string, email: string) {
  const d = await db();
  if (!d) return { found: false as const };
  const ref = orderRef.trim();
  const rows = /^#?\d+$/.test(ref)
    ? await d.select().from(orders).where(eq(orders.id, Number(ref.replace("#", "")))).limit(1)
    : await d.select().from(orders).where(sql`lower(${orders.orderNumber}) = ${ref.toLowerCase()}`).limit(1);
  if (!rows.length) return { found: false as const };
  const order = rows[0];
  const wanted = email.trim().toLowerCase();
  const known = [order.contactEmail];
  const cust = await d.select().from(customers).where(eq(customers.id, order.customerId ?? -1)).limit(1);
  if (cust.length) {
    const user = await d.select().from(users).where(eq(users.id, cust[0].userId)).limit(1);
    known.push(user[0]?.email);
  }
  if (!known.some((k) => k && k.toLowerCase() === wanted)) return { found: false as const };
  return {
    found: true as const,
    status: order.status ?? "pending",
    paymentStatus: order.paymentStatus ?? "unpaid",
    total: String(order.total),
    orderNumber: order.orderNumber,
    fulfillmentMethod: order.fulfillmentMethod ?? "shipping",
  };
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

// ---------- Phase 4: receipts / opt-out / outreach / production / reviews ----------
// DB when 0004 applied; any DB error (e.g. migration pending) falls back to
// labeled in-memory demo storage — never faked as durable or sent.
import type { ReceiptInput } from "./phase4";

export async function addReceipt(input: ReceiptInput): Promise<Row> {
  const values = { createdAt: new Date(), ...input };
  const d = await db();
  if (d) {
    try {
      const r: any = await d.insert(outboundReceipts).values(values as any);
      return { id: Number(r[0]?.insertId ?? 0), ...values };
    } catch { /* 0004 not applied yet -> memory */ }
  }
  const rec = { id: nextId(), ...values };
  mem.receipts.unshift(rec);
  return rec;
}
export async function listReceipts(limit = 100): Promise<Row[]> {
  const d = await db();
  if (d) {
    try {
      const rows = await d.select().from(outboundReceipts).orderBy(desc(outboundReceipts.createdAt)).limit(limit) as Row[];
      return [...mem.receipts, ...rows].slice(0, limit);
    } catch { /* fall through */ }
  }
  return mem.receipts.slice(0, limit);
}

const normContact = (c: string) => c.trim().toLowerCase();
export async function recordOptOut(channel: string, contact: string, optedOut: boolean, source = "inbound") {
  const key = normContact(contact);
  const d = await db();
  if (d) {
    try {
      const existing = await d.select().from(contactOptOuts).where(eq(contactOptOuts.contact, key)).limit(50);
      const row = existing.find((r: any) => r.channel === channel);
      if (row) await d.update(contactOptOuts).set({ optedOut, source, updatedAt: new Date() }).where(eq(contactOptOuts.id, row.id));
      else await d.insert(contactOptOuts).values({ channel, contact: key, optedOut, source });
      return;
    } catch { /* memory */ }
  }
  let r = mem.optOuts.find((x) => x.channel === channel && x.contact === key);
  if (!r) { r = { id: nextId(), channel, contact: key, createdAt: new Date() }; mem.optOuts.unshift(r); }
  Object.assign(r, { optedOut, source, updatedAt: new Date() });
}
export async function isOptedOut(channel: string, contact?: string | null): Promise<boolean> {
  if (!contact) return false;
  const key = normContact(contact);
  const memHit = mem.optOuts.find((x) => x.channel === channel && x.contact === key);
  if (memHit) return !!memHit.optedOut;
  const d = await db();
  if (d) {
    try {
      const rows = await d.select().from(contactOptOuts).where(eq(contactOptOuts.contact, key)).limit(50);
      const row = rows.find((r: any) => r.channel === channel);
      return !!row?.optedOut;
    } catch { return false; }
  }
  return false;
}
export async function listOptOuts(limit = 100): Promise<Row[]> {
  const d = await db();
  if (d) {
    try {
      const rows = await d.select().from(contactOptOuts).orderBy(desc(contactOptOuts.createdAt)).limit(limit) as Row[];
      return [...mem.optOuts, ...rows].slice(0, limit);
    } catch { /* memory */ }
  }
  return mem.optOuts.slice(0, limit);
}

export async function addOutreach(row: Row): Promise<Row> {
  const values = { createdAt: new Date(), updatedAt: new Date(), status: "pending_approval", ...row };
  const d = await db();
  if (d) {
    try {
      const r: any = await d.insert(outreachDrafts).values(values as any);
      return { id: Number(r[0]?.insertId ?? 0), ...values };
    } catch { /* memory */ }
  }
  const rec = { id: nextId(), ...values };
  mem.outreach.unshift(rec);
  return rec;
}
export async function listOutreach(limit = 100): Promise<Row[]> {
  const d = await db();
  if (d) {
    try {
      const rows = await d.select().from(outreachDrafts).orderBy(desc(outreachDrafts.createdAt)).limit(limit) as Row[];
      return [...mem.outreach, ...rows].slice(0, limit);
    } catch { /* memory */ }
  }
  return mem.outreach.slice(0, limit);
}
export async function updateOutreach(id: number, patch: Row) {
  const d = await db();
  if (d) { try { await d.update(outreachDrafts).set({ ...patch, updatedAt: new Date() } as any).where(eq(outreachDrafts.id, id)); } catch { /* demo */ } }
  const r = mem.outreach.find((x) => x.id === id);
  if (r) Object.assign(r, patch, { updatedAt: new Date() });
}

export async function listProduction(limit = 100): Promise<Row[]> {
  const d = await db();
  let jobs: Row[] = [...mem.production];
  let orderRows: Row[] = [];
  if (d) {
    try { jobs = [...jobs, ...(await d.select().from(productionJobs).orderBy(desc(productionJobs.createdAt)).limit(limit) as Row[])]; } catch { /* memory */ }
    try { orderRows = await d.select().from(orders).orderBy(desc(orders.createdAt)).limit(limit) as Row[]; } catch { /* demo */ }
  }
  const byOrder = new Map(jobs.map((j) => [j.orderId, j]));
  // Every paid/confirmed order appears in the queue even before a job row exists.
  for (const o of orderRows) {
    if (!byOrder.has(o.id) && ["confirmed", "processing", "shipped", "delivered"].includes(o.status)) {
      byOrder.set(o.id, { id: 0, orderId: o.id, orderNumber: o.orderNumber, stage: o.status === "shipped" || o.status === "delivered" ? "shipped" : "received", checklist: null, synthetic: true });
    }
  }
  return Array.from(byOrder.values()).slice(0, limit);
}
export async function upsertProduction(orderId: number, patch: Row): Promise<Row> {
  const d = await db();
  if (d) {
    try {
      const existing = await d.select().from(productionJobs).where(eq(productionJobs.orderId, orderId)).limit(1);
      if (existing.length) {
        await d.update(productionJobs).set({ ...patch, updatedAt: new Date() } as any).where(eq(productionJobs.orderId, orderId));
        return { ...existing[0], ...patch };
      }
      const values = { orderId, stage: "received", ...patch };
      const r: any = await d.insert(productionJobs).values(values as any);
      return { id: Number(r[0]?.insertId ?? 0), ...values };
    } catch { /* memory */ }
  }
  let j = mem.production.find((x) => x.orderId === orderId);
  if (!j) { j = { id: nextId(), orderId, stage: "received", checklist: null, createdAt: new Date() }; mem.production.unshift(j); }
  Object.assign(j, patch, { updatedAt: new Date() });
  return j;
}

/** Data for legwork drafts/alerts. Empty in demo (no DB) — never invented. */
export async function legworkData() {
  const d = await db();
  if (!d) return { staleCarts: [] as Row[], deliveredOrders: [] as Row[], variants: [] as Row[], demo: true };
  const contactFor = async (customerId: number) => {
    const cust = await d.select().from(customers).where(eq(customers.id, customerId)).limit(1);
    if (!cust.length) return {};
    const user = await d.select().from(users).where(eq(users.id, cust[0].userId)).limit(1);
    return { contact: user[0]?.email ?? cust[0].phone ?? undefined, channel: user[0]?.email ? "email" : "sms" };
  };
  const cartRows = await d.select().from(carts).orderBy(desc(carts.updatedAt)).limit(100) as Row[];
  const staleCarts: Row[] = [];
  for (const c of cartRows) {
    const items = await d.select().from(cartItems).where(eq(cartItems.cartId, c.id)).limit(20) as Row[];
    if (!items.length) continue;
    const names: string[] = [];
    for (const i of items) {
      const p = await d.select().from(products).where(eq(products.id, i.productId)).limit(1);
      if (p[0]) names.push(p[0].name);
    }
    staleCarts.push({ cartId: c.id, customerId: c.customerId, itemNames: names, updatedAt: c.updatedAt, status: c.status, ...(await contactFor(c.customerId)) });
  }
  const orderRows = await d.select().from(orders).orderBy(desc(orders.createdAt)).limit(100) as Row[];
  const deliveredOrders: Row[] = [];
  for (const o of orderRows.filter((x) => x.status === "delivered")) {
    deliveredOrders.push({ orderId: o.id, orderNumber: o.orderNumber, status: o.status, deliveredAt: o.updatedAt, ...(o.customerId ? await contactFor(o.customerId) : {}) });
  }
  const variantRows = await d.select().from(productVariants).limit(500) as Row[];
  const variants: Row[] = [];
  for (const v of variantRows) {
    const p = await d.select().from(products).where(eq(products.id, v.productId)).limit(1);
    variants.push({ productName: p[0]?.name ?? `Product ${v.productId}`, variantName: v.name, stock: v.stock });
  }
  return { staleCarts, deliveredOrders, variants, demo: false };
}

// ---------- Verified reviews ----------
export async function listReviews(limit = 200): Promise<Row[]> {
  const d = await db();
  let rows: Row[] = [...mem.reviews];
  if (d) {
    try { rows = [...rows, ...(await d.select().from(productReviews).orderBy(desc(productReviews.createdAt)).limit(limit) as Row[])]; } catch { /* memory */ }
  }
  // attach product names when DB available
  if (d) {
    for (const r of rows) {
      if (!r.productName && r.productId) {
        try { const p = await d.select().from(products).where(eq(products.id, r.productId)).limit(1); r.productName = p[0]?.name; } catch { /* ignore */ }
      }
    }
  }
  return rows.slice(0, limit);
}
export async function addReview(row: Row): Promise<Row> {
  const values = { createdAt: new Date(), updatedAt: new Date(), status: "pending", featured: false, ...row };
  const d = await db();
  if (d) {
    try {
      const r: any = await d.insert(productReviews).values(values as any);
      return { id: Number(r[0]?.insertId ?? 0), ...values };
    } catch (e: any) {
      if (/duplicate|unique/i.test(String(e?.message ?? e))) throw new Error("A review already exists for this order item");
      /* 0004 pending -> memory */
    }
  }
  if (mem.reviews.some((x) => x.orderItemId === row.orderItemId))
    throw new Error("A review already exists for this order item");
  const rec = { id: nextId(), ...values };
  mem.reviews.unshift(rec);
  return rec;
}
export async function updateReview(id: number, patch: Row) {
  const d = await db();
  if (d) { try { await d.update(productReviews).set({ ...patch, updatedAt: new Date() } as any).where(eq(productReviews.id, id)); } catch { /* demo */ } }
  const r = mem.reviews.find((x) => x.id === id);
  if (r) Object.assign(r, patch, { updatedAt: new Date() });
}
/**
 * Verify a review submission: order number/id + checkout email must match,
 * order must be DELIVERED, item must belong to the order. Returns items
 * eligible for review (for the form picker) or the chosen item.
 */
export async function verifyReviewOrder(orderRef: string, email: string, orderItemId?: number) {
  const d = await db();
  if (!d) return { ok: false as const, error: "Reviews need the store database — not available in demo mode yet." };
  const idNum = Number(orderRef.replace(/\D/g, ""));
  const rows = idNum
    ? await d.select().from(orders).where(eq(orders.id, idNum)).limit(1)
    : await d.select().from(orders).where(eq(orders.orderNumber, orderRef)).limit(1);
  const order = rows[0];
  if (!order) return { ok: false as const, error: "Order not found with those details." };
  const cust = await d.select().from(customers).where(eq(customers.id, order.customerId ?? -1)).limit(1);
  const user = cust.length ? await d.select().from(users).where(eq(users.id, cust[0].userId)).limit(1) : [];
  if (!user.length || (user[0].email ?? "").toLowerCase() !== email.trim().toLowerCase())
    return { ok: false as const, error: "Order not found with those details." };
  if (order.status !== "delivered")
    return { ok: false as const, error: "Reviews open once your order is delivered." };
  const items = await d.select().from(orderItems).where(eq(orderItems.orderId, order.id)).limit(50) as Row[];
  const enriched: Row[] = [];
  for (const i of items) {
    const p = await d.select().from(products).where(eq(products.id, i.productId)).limit(1);
    enriched.push({ orderItemId: i.id, productId: i.productId, productName: p[0]?.name ?? `Product ${i.productId}` });
  }
  const chosen = orderItemId ? enriched.find((i) => i.orderItemId === orderItemId) : enriched[0];
  if (!chosen) return { ok: false as const, error: "That item is not part of this order." };
  return { ok: true as const, order, customerId: order.customerId, items: enriched, chosen };
}

/**
 * Storefront backend integration: owner-settings access for checkout,
 * order tracking lookup, and public contact/support intake.
 *
 * Privacy rules:
 * - Tracking requires the exact order number plus the checkout contact
 *   (email or phone). A mismatch and a missing order return the same
 *   result, and the response never contains addresses or contact details.
 * - Contact intake requires a name and a phone or email, persists a real
 *   support ticket, and reports honestly whether an owner alert provider
 *   is configured. It never promises a reply it cannot route.
 */
import { randomUUID } from "crypto";
import { desc, eq, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import {
  addresses,
  customers,
  fulfillments,
  orderItems,
  orders,
  ownerNotifications,
  products,
  supportTickets,
  users,
} from "../drizzle/schema";
import { getDb } from "./db";
import { getSettings, addReceipt } from "./opsStore";
import { sendChannelMessage, type SendResult } from "./channels";
import { toCents, type FulfillmentMethod } from "./pricing";
import {
  DEFAULT_STORE_SETTINGS,
  parseStoreSettings,
  type StoreSettings,
} from "./storeSettings";

/**
 * Owner store settings for checkout/pricing. Corrupt or missing settings
 * resolve to the unset defaults, which block checkout (fail closed) —
 * never to invented fees or tax.
 */
export async function getCheckoutSettings(): Promise<StoreSettings> {
  try {
    const ops = await getSettings();
    return ops.storeSettings ?? DEFAULT_STORE_SETTINGS;
  } catch (err) {
    console.error("[storefront] store settings unreadable - failing closed", err);
    return DEFAULT_STORE_SETTINGS;
  }
}

/** Settings snapshot stored on an order; owner alert contacts are stripped. */
export function settingsSnapshotForOrder(settings: StoreSettings): Record<string, unknown> {
  const { ownerAlerts: _ownerAlerts, confirmedByUserId: _by, ...rest } = settings;
  return { ...rest, ownerAlerts: { email: null, phone: null }, confirmedByUserId: null };
}

/** Parse an order's settings snapshot back into settings, or null. */
export function settingsFromSnapshot(snapshot: unknown): StoreSettings | null {
  if (!snapshot || typeof snapshot !== "object") return null;
  try {
    return parseStoreSettings(snapshot);
  } catch {
    return null;
  }
}

export function fulfillmentDetailsForOrder(
  settings: StoreSettings,
  method: FulfillmentMethod,
): Record<string, unknown> {
  return {
    method,
    turnaround: settings.turnaround,
    ...(method === "pickup"
      ? { pickup: { location: settings.pickup.location, hours: settings.pickup.hours } }
      : method === "delivery"
        ? { delivery: { area: settings.delivery.area, feeCents: settings.delivery.feeCents } }
        : {
            shipping: {
              feeCents: settings.shipping.feeCents,
              freeThresholdCents: settings.shipping.freeThresholdCents,
            },
          }),
  };
}

// ---------------------------------------------------------------------------
// Owner alerts (new order / contact message)
// ---------------------------------------------------------------------------

export type OwnerAlertStatus = "sent" | "not_configured" | "failed";

export interface OwnerAlertResult {
  status: OwnerAlertStatus;
  detail: string;
}

/**
 * Which alert channels can actually send: owner alert email needs the
 * Resend provider, owner alert phone needs Twilio. No provider = the
 * explicit not_configured state, never a fake "sent".
 */
export function ownerAlertChannels(
  settings: StoreSettings,
  env: NodeJS.ProcessEnv = process.env,
): Array<{ channel: "email" | "sms"; recipient: string }> {
  const out: Array<{ channel: "email" | "sms"; recipient: string }> = [];
  if (settings.ownerAlerts.email && env.RESEND_API_KEY && env.EMAIL_FROM) {
    out.push({ channel: "email", recipient: settings.ownerAlerts.email });
  }
  if (
    settings.ownerAlerts.phone &&
    env.TWILIO_ACCOUNT_SID &&
    env.TWILIO_AUTH_TOKEN &&
    env.TWILIO_PHONE_NUMBER
  ) {
    out.push({ channel: "sms", recipient: settings.ownerAlerts.phone });
  }
  return out;
}

/**
 * Record an owner-visible notification and, when a provider is configured,
 * email/text the owner alert contact from store settings. The in-app
 * notification always lands when the DB is available; provider delivery
 * status is reported honestly.
 */
export async function alertOwner(input: {
  settings: StoreSettings;
  type: string;
  title: string;
  body: string;
  relatedType?: string;
  relatedId?: number;
  env?: NodeJS.ProcessEnv;
  sendFn?: typeof sendChannelMessage;
}): Promise<OwnerAlertResult> {
  const db = await getDb().catch(() => null);
  if (db) {
    await db
      .insert(ownerNotifications)
      .values({
        type: input.type,
        title: input.title,
        body: input.body.slice(0, 2000),
        relatedType: input.relatedType,
        relatedId: input.relatedId,
        isRead: false,
      })
      .catch((err) => console.error("[storefront] owner notification insert failed", err));
  }
  const channels = ownerAlertChannels(input.settings, input.env);
  if (!channels.length) {
    const hasContact = Boolean(input.settings.ownerAlerts.email || input.settings.ownerAlerts.phone);
    return {
      status: "not_configured",
      detail: hasContact
        ? "Saved for the owner in the store dashboard. Email/text alerts are not configured yet (no provider connected)."
        : "Saved for the owner in the store dashboard. No owner alert email or phone is set in store settings.",
    };
  }
  const send = input.sendFn ?? sendChannelMessage;
  const results: SendResult[] = [];
  for (const c of channels) {
    results.push(
      await send(c.channel, c.recipient, `${input.title}\n${input.body}`, input.env).catch(
        (err): SendResult => ({ status: "failed", detail: String(err?.message ?? err) }),
      ),
    );
  }
  await addReceipt({
    kind: "owner_alert",
    channel: channels.map((c) => c.channel).join("+"),
    status: results.some((r) => r.status === "sent") ? "sent" : "failed",
    actor: "system",
    relatedType: input.relatedType,
    relatedId: input.relatedId,
    detail: results.map((r) => r.status + (r.detail ? `: ${r.detail}` : "")).join("; "),
  }).catch(() => undefined);
  if (results.some((r) => r.status === "sent")) {
    return { status: "sent", detail: "The owner was alerted by " + channels.map((c) => c.channel).join(" and ") + "." };
  }
  return {
    status: "failed",
    detail: "Saved for the owner in the store dashboard, but the email/text alert could not be sent.",
  };
}

// ---------------------------------------------------------------------------
// Order tracking lookup
// ---------------------------------------------------------------------------

const normalizeEmail = (v: string) => v.trim().toLowerCase();
const normalizePhone = (v: string) => {
  const digits = v.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
};

/** Contact verification: email (case-insensitive) or phone (last 10 digits). */
export function contactMatchesOrder(
  contact: string,
  known: Array<string | null | undefined>,
): boolean {
  const value = contact.trim();
  if (!value) return false;
  const isEmail = value.includes("@");
  for (const candidate of known) {
    if (!candidate) continue;
    if (isEmail && candidate.includes("@") && normalizeEmail(candidate) === normalizeEmail(value)) {
      return true;
    }
    if (!isEmail) {
      const a = normalizePhone(value);
      const b = normalizePhone(candidate);
      if (a.length >= 7 && a === b) return true;
    }
  }
  return false;
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  pending: "Order received — waiting for payment",
  confirmed: "Paid and confirmed",
  processing: "Being made / prepared",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  unpaid: "Not paid yet",
  awaiting_payment: "Waiting for payment to finish",
  paid: "Paid",
  partially_refunded: "Partially refunded",
  refunded: "Refunded",
  dead_letter: "Payment needs owner review",
};

export interface OrderTimelineStep {
  key: string;
  label: string;
  state: "done" | "current" | "upcoming";
}

/** Plain-English status timeline for the tracking page. */
export function buildOrderTimeline(order: {
  status: string | null;
  paymentStatus: string | null;
  fulfillmentMethod?: string | null;
}): OrderTimelineStep[] {
  const status = order.status ?? "pending";
  const method = order.fulfillmentMethod ?? "shipping";
  if (status === "cancelled") {
    return [
      { key: "received", label: "Order received", state: "done" },
      { key: "cancelled", label: "Cancelled", state: "current" },
    ];
  }
  if (status === "refunded") {
    return [
      { key: "received", label: "Order received", state: "done" },
      { key: "paid", label: "Paid", state: "done" },
      { key: "refunded", label: "Refunded", state: "current" },
    ];
  }
  const steps: Array<{ key: string; label: string }> = [
    { key: "received", label: "Order received" },
    { key: "paid", label: "Paid and confirmed" },
    { key: "processing", label: "Being made / prepared" },
    method === "pickup"
      ? { key: "ready", label: "Ready for pickup" }
      : method === "delivery"
        ? { key: "out", label: "Out for local delivery" }
        : { key: "shipped", label: "Shipped" },
    {
      key: "delivered",
      label: method === "pickup" ? "Picked up" : "Delivered",
    },
  ];
  const paid = ["paid", "partially_refunded", "refunded"].includes(order.paymentStatus ?? "");
  let currentIndex = 0;
  if (status === "delivered") currentIndex = 4;
  else if (status === "shipped") currentIndex = 3;
  else if (status === "processing") currentIndex = 2;
  else if (status === "confirmed" || paid) currentIndex = 1;
  return steps.map((step, i) => ({
    ...step,
    state: i < currentIndex ? "done" : i === currentIndex ? "current" : "upcoming",
  }));
}

// Simple in-memory throttle for the public tracking lookup.
const trackHits = new Map<string, { count: number; reset: number }>();
export function trackingRateLimited(key: string, limit = 20, windowMs = 10 * 60 * 1000): boolean {
  const now = Date.now();
  if (trackHits.size > 50_000) {
    trackHits.forEach((v, k) => {
      if (now > v.reset) trackHits.delete(k);
    });
  }
  const hit = trackHits.get(key);
  if (!hit || now > hit.reset) {
    trackHits.set(key, { count: 1, reset: now + windowMs });
    return false;
  }
  hit.count += 1;
  return hit.count > limit;
}
export function resetTrackingRateLimitsForTests() {
  trackHits.clear();
}

export interface OrderTrackingResult {
  orderNumber: string;
  status: string;
  statusLabel: string;
  paymentStatus: string;
  paymentLabel: string;
  fulfillmentMethod: string;
  timeline: OrderTimelineStep[];
  items: Array<{
    name: string;
    quantity: number;
    variant: { name: string; color: string | null; size: string | null; material: string | null } | null;
    personalizationText: string | null;
  }>;
  subtotalCents: number;
  fulfillmentCents: number;
  taxCents: number;
  totalCents: number;
  refundedCents: number;
  turnaround: string | null;
  pickup: { location: string | null; hours: string | null } | null;
  trackingNumber: string | null;
  carrier: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Look up one order by exact order number + checkout contact. Returns
 * null for both "no such order" and "contact does not match" so the
 * endpoint cannot be used to probe other customers' orders.
 */
export async function lookupOrderTracking(input: {
  orderNumber: string;
  contact: string;
}): Promise<OrderTrackingResult | null> {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Order tracking is unavailable right now. Please contact the store.",
    });
  }
  const orderNumber = input.orderNumber.trim();
  const [order] = await db
    .select()
    .from(orders)
    .where(sql`lower(${orders.orderNumber}) = ${orderNumber.toLowerCase()}`)
    .limit(1);
  if (!order) return null;

  const knownContacts: Array<string | null | undefined> = [
    order.contactEmail,
    order.contactPhone,
  ];
  const [customer] = await db
    .select()
    .from(customers)
    .where(eq(customers.id, order.customerId ?? -1))
    .limit(1);
  if (customer) {
    knownContacts.push(customer.phone);
    const [user] = await db.select().from(users).where(eq(users.id, customer.userId)).limit(1);
    knownContacts.push(user?.email);
  }
  if (order.shippingAddressId) {
    const [address] = await db
      .select()
      .from(addresses)
      .where(eq(addresses.id, order.shippingAddressId))
      .limit(1);
    knownContacts.push(address?.phone);
  }
  if (!contactMatchesOrder(input.contact, knownContacts)) return null;

  const itemRows = await db
    .select({
      quantity: orderItems.quantity,
      variantSnapshot: orderItems.variantSnapshot,
      personalization: orderItems.personalization,
      productName: products.name,
    })
    .from(orderItems)
    .leftJoin(products, eq(orderItems.productId, products.id))
    .where(eq(orderItems.orderId, order.id));
  const [fulfillment] = await db
    .select()
    .from(fulfillments)
    .where(eq(fulfillments.orderId, order.id))
    .orderBy(desc(fulfillments.id))
    .limit(1);

  const details = (order.fulfillmentDetails ?? {}) as Record<string, any>;
  const method = order.fulfillmentMethod ?? "shipping";
  return {
    orderNumber: order.orderNumber,
    status: order.status ?? "pending",
    statusLabel: ORDER_STATUS_LABELS[order.status ?? "pending"] ?? "In progress",
    paymentStatus: order.paymentStatus ?? "unpaid",
    paymentLabel: PAYMENT_STATUS_LABELS[order.paymentStatus ?? "unpaid"] ?? "Payment status unknown",
    fulfillmentMethod: method,
    timeline: buildOrderTimeline(order),
    items: itemRows.map((row) => {
      const variant = (row.variantSnapshot ?? null) as any;
      const personalization = (row.personalization ?? null) as any;
      return {
        name: row.productName ?? "Item",
        quantity: row.quantity,
        variant: variant
          ? {
              name: variant.name,
              color: variant.color ?? null,
              size: variant.size ?? null,
              material: variant.material ?? null,
            }
          : null,
        personalizationText: personalization?.text ?? null,
      };
    }),
    subtotalCents: toCents(order.subtotal),
    fulfillmentCents: toCents(order.shippingCost),
    taxCents: toCents(order.taxCost),
    totalCents: toCents(order.total),
    refundedCents: order.refundedCents ?? 0,
    turnaround: typeof details.turnaround === "string" ? details.turnaround : null,
    pickup:
      method === "pickup"
        ? {
            location: details.pickup?.location ?? null,
            hours: details.pickup?.hours ?? null,
          }
        : null,
    trackingNumber: fulfillment?.trackingNumber ?? null,
    carrier: fulfillment?.carrier ?? null,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Public contact / support intake
// ---------------------------------------------------------------------------

export interface ContactIntakeInput {
  name: string;
  email?: string | null;
  phone?: string | null;
  message: string;
  subject?: string | null;
  category?: string | null;
  orderNumber?: string | null;
}

/** Validation shared by the router schema and tests. Returns problems. */
export function contactIntakeProblems(input: Partial<ContactIntakeInput>): string[] {
  const problems: string[] = [];
  if (!input.name?.trim()) problems.push("Enter your name.");
  if (!input.email?.trim() && !input.phone?.trim()) {
    problems.push("Enter a phone number or email so the store can reply.");
  }
  if (input.email?.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) {
    problems.push("Enter a valid email address.");
  }
  if (input.phone?.trim() && normalizePhone(input.phone).length < 7) {
    problems.push("Enter a valid phone number.");
  }
  if (!input.message?.trim()) problems.push("Enter a message.");
  return problems;
}

export interface ContactTicketResult {
  ticketNumber: string;
  status: "open";
  alertStatus: OwnerAlertStatus;
  /** Honest customer-facing sentence; never promises an unrouted reply. */
  message: string;
}

/**
 * Persist a contact/support ticket and alert the owner. Throws (saving
 * nothing) when the database is unavailable — no fake success.
 */
export async function createContactTicket(input: {
  intake: ContactIntakeInput;
  customerId?: number | null;
  settings?: StoreSettings;
  env?: NodeJS.ProcessEnv;
  sendFn?: typeof sendChannelMessage;
}): Promise<ContactTicketResult> {
  const problems = contactIntakeProblems(input.intake);
  if (problems.length) {
    throw new TRPCError({ code: "BAD_REQUEST", message: problems.join(" ") });
  }
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Messages cannot be saved right now. Please contact the store directly.",
    });
  }
  const settings = input.settings ?? (await getCheckoutSettings());
  const intake = input.intake;
  const orderNumber = intake.orderNumber?.trim().toUpperCase() || null;

  // Link to the order only when the contact proves it is theirs; otherwise
  // keep the mentioned number as text for the owner without leaking state.
  let orderId: number | null = null;
  if (orderNumber) {
    const [order] = await db
      .select()
      .from(orders)
      .where(sql`lower(${orders.orderNumber}) = ${orderNumber.toLowerCase()}`)
      .limit(1)
      .catch(() => []);
    if (
      order &&
      contactMatchesOrder(intake.email?.trim() || intake.phone?.trim() || "", [
        order.contactEmail,
        order.contactPhone,
      ])
    ) {
      orderId = order.id;
    }
  }

  const ticketNumber = `TKT-${Date.now()}-${randomUUID().slice(0, 6).toUpperCase()}`;
  const subject =
    intake.subject?.trim() ||
    (orderNumber ? `Message about order ${orderNumber}` : "Website contact message");
  const inserted: any = await db.insert(supportTickets).values({
    customerId: input.customerId ?? null,
    ticketNumber,
    subject: subject.slice(0, 255),
    description: intake.message.trim(),
    category: intake.category?.trim() || "contact",
    priority: "medium",
    status: "open",
    contactName: intake.name.trim(),
    contactEmail: intake.email?.trim() || null,
    contactPhone: intake.phone?.trim() || null,
    orderNumber,
    orderId,
    alertStatus: "not_configured",
  });
  const ticketId = Number(inserted?.[0]?.insertId ?? 0);

  const alert = await alertOwner({
    settings,
    type: "support",
    title: `New customer message (${ticketNumber})`,
    body:
      `From: ${intake.name.trim()}` +
      (intake.email ? ` <${intake.email.trim()}>` : "") +
      (intake.phone ? ` ${intake.phone.trim()}` : "") +
      (orderNumber ? `\nOrder: ${orderNumber}` : "") +
      `\n${intake.message.trim().slice(0, 1000)}`,
    relatedType: "ticket",
    relatedId: ticketId || undefined,
    env: input.env,
    sendFn: input.sendFn,
  });
  if (ticketId) {
    await db
      .update(supportTickets)
      .set({ alertStatus: alert.status, alertDetail: alert.detail })
      .where(eq(supportTickets.id, ticketId))
      .catch(() => undefined);
  }

  const directContact = [settings.contactPhone, settings.contactEmail].filter(Boolean).join(" or ");
  return {
    ticketNumber,
    status: "open",
    alertStatus: alert.status,
    message:
      alert.status === "sent"
        ? `Thanks, ${intake.name.trim()}. Your message was saved as ${ticketNumber} and the owner was alerted.`
        : `Thanks, ${intake.name.trim()}. Your message was saved as ${ticketNumber} for the owner. ` +
          alert.detail +
          (directContact ? ` For anything urgent, contact the store at ${directContact}.` : ""),
  };
}

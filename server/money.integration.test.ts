/**
 * H10: money-path integration tests against a real MySQL/MariaDB built from
 * the journaled migrations. Each test reproduces an audit finding.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import express from "express";
import type { AddressInfo } from "net";
import { createHmac, randomUUID } from "crypto";
import { eq } from "drizzle-orm";
import { appRouter } from "./routers";
import { getDb, priceItems } from "./db";
import { handleSquareWebhook } from "./webhook";
import { requestRefund, isPaymentsPaused, processSquareEvent, deactivateSquarePaymentLinkForOrder } from "./payments";
import { getSettings } from "./opsStore";
import { getOrCreateCustomer } from "./db";
import type { TrpcContext } from "./_core/context";
import {
  users, products, productVariants, orders, orderItems, refunds, heldWebhookEvents, processedWebhookEvents, systemSettings, cartItems, addresses, inboxMessages, customers,
  ownerNotifications, outboundReceipts, supportTickets,
} from "../drizzle/schema";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
let db: Db;
let server: ReturnType<express.Express["listen"]>;
let hookUrl = "";
let customerUser: any;
let otherUser: any;
let ownerUser: any;
let productId = 0;

function ctx(user: any): TrpcContext {
  return { user, req: { protocol: "https", headers: {}, ip: "127.0.0.1" } as any, res: { cookie() {}, clearCookie() {} } as any };
}
const asCustomer = () => appRouter.createCaller(ctx(customerUser));
const asOther = () => appRouter.createCaller(ctx(otherUser));
const asOwner = () => appRouter.createCaller(ctx(ownerUser));

async function insertUser(openId: string, role: "user" | "super_admin") {
  await db.insert(users).values({ openId, name: openId, email: openId + "@example.test", role });
  const [u] = await db.select().from(users).where(eq(users.openId, openId));
  return u;
}

const ADDRESS = { fullName: "Test Buyer", street1: "1 Placeholder St", city: "Mobile", state: "AL", postalCode: "36602", country: "US" };

async function placeOrder(quantity = 2) {
  return asCustomer().orders.create({ items: [{ productId, quantity }], shippingAddress: ADDRESS, contactEmail: "buyer@example.test" });
}
/** Simulates createCheckout having produced a Square payment link. */
async function linkToSquare(orderId: number, paymentLinkId?: string) {
  const squareOrderId = "sq-order-" + orderId + "-" + randomUUID().slice(0, 8);
  await db.update(orders).set({ paymentProvider: "square", paymentStatus: "awaiting_payment", squareOrderId,
    ...(paymentLinkId ? { squarePaymentLinkId: paymentLinkId, squareCheckoutUrl: "https://square.link/u/" + paymentLinkId } : {}) })
    .where(eq(orders.id, orderId));
  return squareOrderId;
}
async function getOrder(id: number) {
  const [o] = await db.select().from(orders).where(eq(orders.id, id));
  return o;
}
async function postEvent(event: any, sign = true) {
  const body = JSON.stringify(event);
  const sig = createHmac("sha256", process.env.SQUARE_WEBHOOK_SIGNATURE_KEY!).update(process.env.SQUARE_WEBHOOK_NOTIFICATION_URL! + body).digest("base64");
  const res = await fetch(hookUrl, { method: "POST", headers: { "content-type": "application/json", ...(sign ? { "x-square-hmacsha256-signature": sig } : {}) }, body });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
function paymentEvent(squareOrderId: string, amountCents: number, opts: { eventId?: string; paymentId?: string; type?: string } = {}) {
  return {
    event_id: opts.eventId ?? randomUUID(),
    type: opts.type ?? "payment.updated",
    data: { object: { payment: { id: opts.paymentId ?? "pay-" + squareOrderId, status: "COMPLETED", order_id: squareOrderId, amount_money: { amount: amountCents, currency: "USD" } } } },
  };
}
function refundEvent(refundId: string, paymentId: string, amountCents: number, status = "COMPLETED") {
  return { event_id: randomUUID(), type: "refund.updated", data: { object: { refund: { id: refundId, payment_id: paymentId, status, amount_money: { amount: amountCents, currency: "USD" } } } } };
}
/** Owner-confirmed store rules: $10 shipping (free >= $100), 8% tax, pickup/delivery on, $6 name add-on. */
const CONFIRMED_STORE_SETTINGS = {
  version: 1,
  contactPhone: "(251) 555-0100",
  contactEmail: "shop@example.test",
  pickup: { enabled: true, location: "Mobile pickup counter", hours: "Mon-Fri 9-5" },
  delivery: { enabled: true, area: "Mobile and Saraland", feeCents: 500 },
  shipping: { enabled: true, feeCents: 1000, freeThresholdCents: 10000 },
  taxRateBps: 800,
  turnaround: "3-5 business days",
  policies: { refund: null, privacy: null, terms: null },
  saleBanner: { enabled: false, text: null },
  personalization: { nameAddOnFeeCents: 600 },
  ownerAlerts: { email: "owner@example.test", phone: null },
  storeRulesConfirmed: true,
  confirmedAt: "2026-12-23T17:00:00.000Z",
  confirmedByUserId: 1,
};
async function setStoreSettings(value: any) {
  await db.delete(systemSettings).where(eq(systemSettings.key, "owner_store_settings"));
  if (value !== null) {
    await db.insert(systemSettings).values({
      key: "owner_store_settings",
      value: typeof value === "string" ? value : JSON.stringify(value),
      type: "json",
    });
  }
}
async function setSettings(value: any) {
  await db.delete(systemSettings).where(eq(systemSettings.key, "ops_settings"));
  if (value !== null) await db.insert(systemSettings).values({ key: "ops_settings", value: typeof value === "string" ? value : JSON.stringify(value), type: "json" });
}
/** Fake Square refunds API for requestRefund. */
function fakeSquareRefund(status: string, calls: any[]) {
  return (async (_url: any, init: any) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    return new Response(JSON.stringify({ refund: { id: "rf-" + randomUUID().slice(0, 8), status } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

beforeAll(async () => {
  const d = await getDb();
  if (!d) throw new Error("DATABASE_URL not set for integration tests");
  db = d;
  customerUser = await insertUser("it-customer", "user");
  otherUser = await insertUser("it-other", "user");
  ownerUser = await insertUser("it-owner", "super_admin");
  const r: any = await db.insert(products).values({ name: "Placeholder Tee", basePrice: "25.00", status: "active", sku: "IT-TEE" });
  productId = Number(r[0].insertId);
  const app = express();
  app.post("/hook", express.raw({ type: "*/*" }), handleSquareWebhook);
  await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
  hookUrl = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/hook";
});
afterAll(async () => {
  await new Promise((r) => server?.close(r));
});
/**
 * Seed a live publish record. Production fail-closed behavior holds Square
 * payments unless the store publish state is "live"
 * (isStoreLiveForPayments); the default record is "draft", so without this
 * seed every signed webhook is held by the kill-switch path (Dec 24 DB
 * proof: 14/46 failures, one root cause). Test setup only — production
 * behavior unchanged.
 */
async function setPublishLive() {
  await db.delete(systemSettings).where(eq(systemSettings.key, "owner_publish_state"));
  await db.insert(systemSettings).values({
    key: "owner_publish_state",
    value: JSON.stringify({
      version: 1,
      state: "live",
      currentVersionId: null,
      versions: [],
      updatedAt: "2026-12-23T17:00:00.000Z",
      updatedByUserId: null,
      reason: "integration test seed: store published live",
    }),
    type: "json",
  });
}

beforeEach(async () => {
  await setSettings(null); // defaults: payments live, every channel DRAFT
  await setStoreSettings(CONFIRMED_STORE_SETTINGS);
  await setPublishLive();
});

describe("C3: checkout stores the shipping address and clears the cart", () => {
  it("creates the order server-priced, with a linked address, contact email, and an empty cart", async () => {
    await asCustomer().cart.addItem({ productId, quantity: 2 });
    expect((await asCustomer().cart.getItems()).length).toBe(1);
    const order = await asCustomer().orders.create({ items: [{ productId, quantity: 2 }], shippingAddress: ADDRESS, contactEmail: "buyer@example.test", fromCart: true });
    const row = await getOrder(order.id);
    expect(row.total).toBe("64.00"); // 50 + 10 shipping + 4 tax, computed on the server
    expect(row.shippingAddressId).toBeTruthy();
    expect(row.contactEmail).toBe("buyer@example.test");
    const [addr] = await db.select().from(addresses).where(eq(addresses.id, row.shippingAddressId!));
    expect(addr.street1).toBe(ADDRESS.street1);
    expect((await asCustomer().cart.getItems()).length).toBe(0);
    const detail = await asCustomer().orders.getById({ id: order.id });
    expect(detail.shippingAddress?.postalCode).toBe("36602");
  });

  it("rejects an unavailable product with a shopper-readable BAD_REQUEST", async () => {
    await expect(asCustomer().orders.create({ items: [{ productId: 987654, quantity: 1 }], shippingAddress: ADDRESS }))
      .rejects.toMatchObject({ code: "BAD_REQUEST", message: "Product 987654 is not available" });
  });

  it("rejects an order without a shipping address", async () => {
    await expect(asCustomer().orders.create({ items: [{ productId, quantity: 1 }] } as any)).rejects.toThrow(/shipping address/i);
  });

  it("rejects another customer's saved address", async () => {
    const mine = await placeOrder(1);
    const addrId = (await getOrder(mine.id)).shippingAddressId!;
    await expect(asOther().orders.create({ items: [{ productId, quantity: 1 }], shippingAddressId: addrId })).rejects.toThrow(/Unauthorized/);
  });
});

describe("C2: late or duplicate payment events never regress an order", () => {
  it("marks paid once, ignores the duplicate, and keeps a shipped order shipped", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id);
    const ev = paymentEvent(sq, 6400);
    expect((await postEvent(ev)).json.outcome).toBe("marked_paid");
    let row = await getOrder(order.id);
    expect([row.status, row.paymentStatus]).toEqual(["confirmed", "paid"]);
    expect((await postEvent(ev)).json.duplicate).toBe(true);

    await asOwner().admin.orders.updateStatus({ id: order.id, status: "shipped" });
    // A different, late payment.updated for the same payment (Square sends one on any field change).
    const late = await postEvent(paymentEvent(sq, 6400));
    expect(late.status).toBe(200);
    row = await getOrder(order.id);
    expect([row.status, row.paymentStatus]).toEqual(["shipped", "paid"]);
  });

  it("a second completed payment (different payment id) cannot reopen a shipped order", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id);
    await postEvent(paymentEvent(sq, 6400, { paymentId: "pay-first-" + order.id }));
    await asOwner().admin.orders.updateStatus({ id: order.id, status: "shipped" });
    const res = await postEvent(paymentEvent(sq, 6400, { paymentId: "pay-second-" + order.id }));
    expect(res.json.outcome).toBe("ignored_state");
    const row = await getOrder(order.id);
    expect([row.status, row.paymentStatus, row.squarePaymentId]).toEqual(["shipped", "paid", "pay-first-" + order.id]);
  });

  it("refuses unsigned events and dead-letters amount mismatches (not processed)", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id);
    expect((await postEvent(paymentEvent(sq, 6400), false)).status).toBe(401);
    const ev = paymentEvent(sq, 100);
    expect((await postEvent(ev)).json.outcome).toBe("amount_mismatch");
    expect((await getOrder(order.id)).paymentStatus).toBe("awaiting_payment");
    const [dead] = await db.select().from(heldWebhookEvents).where(eq(heldWebhookEvents.eventId, ev.event_id));
    expect(dead.status).toBe("dead_letter");
    expect(JSON.parse(dead.lastError!)).toMatchObject({ reason: "amount_mismatch", orderId: order.id, expectedCents: 6400, receivedCents: 100 });
    expect(await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, ev.event_id))).toHaveLength(0);
    const notes = await db.select().from(ownerNotifications).where(eq(ownerNotifications.relatedId, order.id));
    expect(notes.some((n) => n.title.includes("amount mismatch"))).toBe(true);
    // Redelivery is idempotent: same outcome, still one dead-letter row.
    expect((await postEvent(ev)).json.outcome).toBe("amount_mismatch");
    expect(await db.select().from(heldWebhookEvents).where(eq(heldWebhookEvents.eventId, ev.event_id))).toHaveLength(1);
  });

  it("does not move fulfilment backwards from the admin API", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id);
    await postEvent(paymentEvent(sq, 6400));
    await asOwner().admin.orders.updateStatus({ id: order.id, status: "shipped" });
    await expect(asOwner().admin.orders.updateStatus({ id: order.id, status: "processing" })).rejects.toThrow(/forward/);
  });
});

describe("C1/H9: kill switch holds events durably and replays them", () => {
  it("stores the full payload while paused and applies it when the switch is lifted", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id);
    await asOwner().ops.updateSettings({ paymentsKillSwitch: true });
    const ev = paymentEvent(sq, 6400);
    const res = await postEvent(ev);
    expect(res.json.held).toBe(true);
    expect((await getOrder(order.id)).paymentStatus).toBe("awaiting_payment");
    const [held] = await db.select().from(heldWebhookEvents).where(eq(heldWebhookEvents.eventId, ev.event_id));
    expect(JSON.parse(held.payload).data.object.payment.order_id).toBe(sq);
    expect((await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, ev.event_id))).length).toBe(0);

    const lifted: any = await asOwner().ops.updateSettings({ paymentsKillSwitch: false });
    expect(lifted.replay.replayed).toBeGreaterThanOrEqual(1);
    const row = await getOrder(order.id);
    expect([row.status, row.paymentStatus]).toEqual(["confirmed", "paid"]);
    const [after] = await db.select().from(heldWebhookEvents).where(eq(heldWebhookEvents.eventId, ev.event_id));
    expect(after.status).toBe("replayed");
    // Square redelivering the same event later is a no-op.
    expect((await postEvent(ev)).json.duplicate).toBe(true);
  });

  it("refuses a manual replay while still paused", async () => {
    await asOwner().ops.updateSettings({ paymentsKillSwitch: true });
    await expect(asOwner().payment.replayHeldEvents({ confirm: true })).rejects.toThrow(/paused/);
  });

  it("fails closed when settings are unreadable", async () => {
    await setSettings("{not json");
    expect(await isPaymentsPaused()).toBe(true);
  });
});

describe("H2: closed orders cannot go back through checkout", () => {
  it("rejects checkout for a refunded or cancelled order and leaves its state alone", async () => {
    const order = await placeOrder();
    await db.update(orders).set({ status: "refunded", paymentStatus: "refunded" }).where(eq(orders.id, order.id));
    await expect(asCustomer().payment.createCheckout({ orderId: order.id })).rejects.toThrow(/checkout is only available/);
    expect((await getOrder(order.id)).paymentStatus).toBe("refunded");

    const second = await placeOrder();
    await asOwner().admin.orders.updateStatus({ id: second.id, status: "cancelled" });
    await expect(asCustomer().payment.createCheckout({ orderId: second.id })).rejects.toThrow(/Order is cancelled; checkout is only available/);
  });

  it("still lets a pending order check out (demo mode records, never charges)", async () => {
    const order = await placeOrder();
    const res = await asCustomer().payment.createCheckout({ orderId: order.id });
    expect(res.mode).toBe("demo");
    expect((await getOrder(order.id)).paymentStatus).toBe("unpaid");
  });

  it("lets a legacy pending order with paymentStatus NULL check out", async () => {
    const order = await placeOrder();
    await db.update(orders).set({ paymentStatus: null }).where(eq(orders.id, order.id));
    const res = await asCustomer().payment.createCheckout({ orderId: order.id });
    expect(res.mode).toBe("demo");
    expect((await getOrder(order.id)).paymentStatus).toBe("unpaid");
  });
});

describe("H1: refunds - remainder, completion-driven status, unique idempotency", () => {
  async function paidOrder() {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id);
    await postEvent(paymentEvent(sq, 6400, { paymentId: "pay-" + order.id }));
    return { id: order.id, paymentId: "pay-" + order.id };
  }

  it("does not mark refunded until Square completes, then refunds the remainder", async () => {
    const { id, paymentId } = await paidOrder();
    const calls: any[] = [];
    const first = await requestRefund({ orderId: id, amountCents: 2000 }, { fetchFn: fakeSquareRefund("PENDING", calls) });
    expect((await getOrder(id)).paymentStatus).toBe("paid"); // pending refund changes nothing yet
    await postEvent(refundEvent(first.refundId, paymentId, 2000));
    let row = await getOrder(id);
    expect([row.paymentStatus, row.refundedCents]).toEqual(["partially_refunded", 2000]);

    await expect(requestRefund({ orderId: id, amountCents: 5000 }, { fetchFn: fakeSquareRefund("COMPLETED", calls) })).rejects.toThrow(/remaining/);
    await requestRefund({ orderId: id }, { fetchFn: fakeSquareRefund("COMPLETED", calls) }); // full remainder = 4400
    row = await getOrder(id);
    expect([row.status, row.paymentStatus, row.refundedCents]).toEqual(["refunded", "refunded", 6400]);
    expect(calls.map((c) => c.amount_money.amount)).toEqual([2000, 4400]);
  });

  it("uses a different idempotency key for two equal partial refunds", async () => {
    const { id } = await paidOrder();
    const calls: any[] = [];
    await requestRefund({ orderId: id, amountCents: 1000 }, { fetchFn: fakeSquareRefund("COMPLETED", calls) });
    await requestRefund({ orderId: id, amountCents: 1000 }, { fetchFn: fakeSquareRefund("COMPLETED", calls) });
    expect(calls[0].idempotency_key).not.toBe(calls[1].idempotency_key);
    expect((await getOrder(id)).refundedCents).toBe(2000);
  });

  it("a late payment.updated after a full refund leaves the order refunded (C2)", async () => {
    const { id, paymentId } = await paidOrder();
    await requestRefund({ orderId: id }, { fetchFn: fakeSquareRefund("COMPLETED", []) });
    const [o] = await db.select().from(orders).where(eq(orders.id, id));
    await postEvent(paymentEvent(o.squareOrderId!, 6400, { paymentId }));
    const row = await getOrder(id);
    expect([row.status, row.paymentStatus]).toEqual(["refunded", "refunded"]);
  });

  it("records a refund issued in the Square dashboard", async () => {
    const { id, paymentId } = await paidOrder();
    await postEvent(refundEvent("rf-dashboard-" + id, paymentId, 6400));
    const rows = await db.select().from(refunds).where(eq(refunds.orderId, id));
    expect(rows).toHaveLength(1);
    expect((await getOrder(id)).paymentStatus).toBe("refunded");
  });

  it("is owner-only", async () => {
    const { id } = await paidOrder();
    await expect(asCustomer().payment.refundPayment({ orderId: id })).rejects.toThrow();
  });
});

describe("H5: website chat respects DRAFT/OFF", () => {
  it("returns a holding reply in the default DRAFT mode and queues the AI answer for approval", async () => {
    const res = await asCustomer().ops.chat({ sessionId: "it-session-1", message: "How much is shipping?" });
    expect(res.held).toBe(true);
    expect(res.reply).toMatch(/owner reviews website chats/);
    const rows = await db.select().from(inboxMessages).where(eq(inboxMessages.channel, "website"));
    expect(rows.some((r) => r.status === "awaiting_approval" && (r.aiReply ?? "").length > 0)).toBe(true);
  });

  it("answers directly only when the owner switches the website to AUTO", async () => {
    await asOwner().ops.updateSettings({ modes: { website: "auto" } });
    const res = await asCustomer().ops.chat({ sessionId: "it-session-2", message: "How much is shipping?" });
    expect(res.held).toBe(false);
    expect(res.reply).toMatch(/Shipping/);
  });
});

describe("H6/L5: owner data and access", () => {
  it("serves real orders to the owner and forbids customers", async () => {
    const order = await placeOrder();
    const list = await asOwner().admin.orders.list({ search: String(order.id), limit: 50, offset: 0 });
    expect(list.rows.some((r) => r.id === order.id)).toBe(true);
    const detail = await asOwner().admin.orders.get({ id: order.id });
    expect(detail.shippingAddress?.city).toBe("Mobile");
    const summary = await asOwner().admin.summary();
    expect(summary.totalOrders).toBeGreaterThan(0);
    await expect(asCustomer().admin.orders.list({ limit: 50, offset: 0 })).rejects.toThrow();
    // L5: the owner can open a customer's order through orders.getById.
    expect((await asOwner().orders.getById({ id: order.id })).id).toBe(order.id);
    await expect(asOther().orders.getById({ id: order.id })).rejects.toThrow(/Unauthorized/);
  });
});

describe("M5: foreign keys are enforced", () => {
  /** Resolves to the MySQL errno of the (possibly wrapped) error. */
  async function errnoOf(p: Promise<unknown>): Promise<number | undefined> {
    try { await p; return undefined; } catch (err: any) {
      for (let e = err, i = 0; e && i < 5; e = e.cause, i++) if (typeof e.errno === "number") return e.errno;
      return -1;
    }
  }
  it("rejects an order item that points at a missing order", async () => {
    // 1452 = ER_NO_REFERENCED_ROW_2: the FK itself rejected the row (not a typo or other insert error).
    expect(await errnoOf(db.insert(orderItems).values({ orderId: 999999, productId, quantity: 1, pricePerUnit: "1.00", totalPrice: "1.00" }))).toBe(1452);
    // and a cart item for a missing cart
    expect(await errnoOf(db.insert(cartItems).values({ cartId: 999999, productId, quantity: 1, priceAtTime: "1.00" }))).toBe(1452);
  });
});

async function paidOrderFor(quantity = 2) {
  const order = await placeOrder(quantity);
  const sq = await linkToSquare(order.id);
  await postEvent(paymentEvent(sq, 6400, { paymentId: "pay-" + order.id }));
  return { id: order.id, paymentId: "pay-" + order.id, squareOrderId: sq };
}
const respond = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

describe("PR #5 review fixes: webhook retries", () => {
  it("a transient Square order lookup failure throws (Square retries) and is not recorded as processed", async () => {
    const ev = paymentEvent("sq-unknown-" + randomUUID().slice(0, 8), 6400);
    const unavailable = (async () => respond(503, {})) as unknown as typeof fetch;
    await expect(processSquareEvent(db, ev, { fetchFn: unavailable })).rejects.toThrow(/will retry/);
    const offline = (async () => { throw new Error("ECONNRESET"); }) as unknown as typeof fetch;
    await expect(processSquareEvent(db, ev, { fetchFn: offline })).rejects.toThrow(/will retry/);
    expect(await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, ev.event_id))).toHaveLength(0);
    // Only a confirmed-missing order (404) is acknowledged without retry —
    // as a dead-letter for owner reconciliation, NOT as processed.
    const missing = (async () => respond(404, {})) as unknown as typeof fetch;
    expect(await processSquareEvent(db, ev, { fetchFn: missing })).toBe("order_not_found");
    expect(await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, ev.event_id))).toHaveLength(0);
    const [dead] = await db.select().from(heldWebhookEvents).where(eq(heldWebhookEvents.eventId, ev.event_id));
    expect(dead.status).toBe("dead_letter");
    expect(JSON.parse(dead.lastError!)).toMatchObject({ reason: "order_not_found" });
    // Replay while still unreconciled stays dead_letter (never "replayed").
    // The tRPC replay path uses the default fetch, so stub the Square order
    // lookup to a confirmed-missing 404 — otherwise it calls the real Square
    // API with the test token and the lookup throws instead of reconciling
    // as order_not_found. Test-only stub; production fetch unchanged.
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => respond(404, {})) as unknown as typeof fetch;
    let replay1: any;
    try {
      replay1 = await asOwner().payment.replayHeldEvents({ confirm: true });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(replay1.outcomes.order_not_found).toBeGreaterThanOrEqual(1);
    const [stillDead] = await db.select().from(heldWebhookEvents).where(eq(heldWebhookEvents.eventId, ev.event_id));
    expect(stillDead.status).toBe("dead_letter");
    // Once the order exists, replay reconciles it and closes the dead-letter.
    const order = await placeOrder();
    await db.update(orders).set({ paymentProvider: "square", paymentStatus: "awaiting_payment",
      squareOrderId: ev.data.object.payment.order_id }).where(eq(orders.id, order.id));
    await asOwner().payment.replayHeldEvents({ confirm: true });
    const [closed] = await db.select().from(heldWebhookEvents).where(eq(heldWebhookEvents.eventId, ev.event_id));
    expect(closed.status).toBe("replayed");
    expect((await getOrder(order.id)).paymentStatus).toBe("paid");
    expect(await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, ev.event_id))).toHaveLength(1);
  });

  it("a second, different payment for an already-paid order is not applied", async () => {
    const { id, squareOrderId } = await paidOrderFor();
    const res = await postEvent(paymentEvent(squareOrderId, 6400, { paymentId: "pay-second-" + id }));
    expect(res.json.outcome).toBe("ignored_state");
    expect((await getOrder(id)).squarePaymentId).toBe("pay-" + id);
  });

  it("never deletes the payment link when the order becomes paid (DELETE would cancel the Square order)", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id, "pl-paid-" + order.id);
    const calls: any[] = [];
    const fakeFetch = (async (url: any, init: any) => {
      calls.push({ url: String(url), method: init.method });
      return respond(200, { id: "pl-paid-" + order.id });
    }) as unknown as typeof fetch;
    const outcome = await processSquareEvent(db, paymentEvent(sq, 6400), {
      fetchFn: fakeFetch,
      env: { SQUARE_ACCESS_TOKEN: "test-token", SQUARE_ENVIRONMENT: "sandbox" } as NodeJS.ProcessEnv,
    });
    expect(outcome).toBe("marked_paid");
    expect((await getOrder(order.id)).paymentStatus).toBe("paid");
    // Paid-link deactivation is a deliberate no-op: no Square call at all.
    expect(calls).toEqual([]);
    const receipts = await db.select().from(outboundReceipts).where(eq(outboundReceipts.relatedId, order.id));
    expect(receipts.some((r) => r.kind === "square_payment_link")).toBe(false);
  });

  it("a Square outage after payment cannot un-pay the order (paid link is never deleted)", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id, "pl-paid-fail-" + order.id);
    let fetchCalls = 0;
    const fakeFetch = (async () => { fetchCalls++; return respond(500, { errors: [{ code: "INTERNAL" }] }); }) as unknown as typeof fetch;
    const outcome = await processSquareEvent(db, paymentEvent(sq, 6400), {
      fetchFn: fakeFetch,
      env: { SQUARE_ACCESS_TOKEN: "test-token", SQUARE_ENVIRONMENT: "sandbox" } as NodeJS.ProcessEnv,
    });
    expect(outcome).toBe("marked_paid");
    const row = await getOrder(order.id);
    expect([row.status, row.paymentStatus]).toEqual(["confirmed", "paid"]);
    expect(fetchCalls).toBe(0); // no DELETE attempted for a paid link
    const receipts = await db.select().from(outboundReceipts).where(eq(outboundReceipts.relatedId, order.id));
    expect(receipts.some((r) => r.kind === "square_payment_link")).toBe(false);
    const notes = await db.select().from(ownerNotifications).where(eq(ownerNotifications.relatedId, order.id));
    expect(notes.some((n) => n.title.includes("still live"))).toBe(false);
  });

  it("cancellation cleanup reconciles a delayed Square payment instead of deleting its link", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id, "pl-late-" + order.id);
    await db.update(orders).set({ status: "cancelled" }).where(eq(orders.id, order.id));
    const methods: string[] = [];
    const fakeFetch = (async (url: any, init: any) => {
      methods.push(init.method);
      if (String(url).includes("/payment-links/")) return respond(200, { payment_link: { id: "pl-late-" + order.id, order_id: sq } });
      return respond(200, { order: { id: sq, state: "COMPLETED", reference_id: String(order.id),
        total_money: { amount: 6400, currency: "USD" },
        tenders: [{ payment_id: "pay-late-" + order.id, amount_money: { amount: 6400, currency: "USD" } }] } });
    }) as unknown as typeof fetch;
    const result = await deactivateSquarePaymentLinkForOrder(
      { id: order.id, squarePaymentLinkId: "pl-late-" + order.id }, "cancelled",
      { db, fetchFn: fakeFetch, env: { SQUARE_ACCESS_TOKEN: "test-token", SQUARE_ENVIRONMENT: "sandbox" } as NodeJS.ProcessEnv });
    expect(result.outcome).toBe("skipped");
    expect(result.reconciledPaymentId).toBe("pay-late-" + order.id);
    expect(methods).not.toContain("DELETE");
    const row = await getOrder(order.id);
    expect([row.status, row.paymentStatus, row.squarePaymentId]).toEqual(["confirmed", "paid", "pay-late-" + order.id]);
  });

  it("cancellation cleanup fails safe without DELETE when Square state is unknown", async () => {
    const order = await placeOrder();
    await linkToSquare(order.id, "pl-unknown-" + order.id);
    await db.update(orders).set({ status: "cancelled" }).where(eq(orders.id, order.id));
    const methods: string[] = [];
    const fakeFetch = (async (_url: any, init: any) => {
      methods.push(init.method);
      return respond(503, { errors: [{ code: "UNAVAILABLE" }] });
    }) as unknown as typeof fetch;
    const result = await deactivateSquarePaymentLinkForOrder(
      { id: order.id, squarePaymentLinkId: "pl-unknown-" + order.id }, "cancelled",
      { db, fetchFn: fakeFetch, env: { SQUARE_ACCESS_TOKEN: "test-token", SQUARE_ENVIRONMENT: "sandbox" } as NodeJS.ProcessEnv });
    expect(result.outcome).toBe("failed");
    expect(methods).toEqual(["GET"]);
    expect((await getOrder(order.id)).status).toBe("cancelled");
    const receipts = await db.select().from(outboundReceipts).where(eq(outboundReceipts.relatedId, order.id));
    expect(receipts.some((r) => r.kind === "square_payment_link" && r.status === "failed")).toBe(true);
  });
});

describe("PR #5 review fixes: refund safety", () => {
  it("an ambiguous Square failure keeps the reservation; the retry reuses the original idempotency key", async () => {
    const { id } = await paidOrderFor();
    const calls: any[] = [];
    const timeout = (async (_u: any, init: any) => { calls.push(JSON.parse(init.body)); throw new Error("socket timeout"); }) as unknown as typeof fetch;
    await expect(requestRefund({ orderId: id, amountCents: 1500 }, { fetchFn: timeout })).rejects.toThrow(/did not confirm/);
    let rows = await db.select().from(refunds).where(eq(refunds.orderId, id));
    expect(rows.map((r) => r.status)).toEqual(["pending"]);
    // A different amount is refused while the first attempt is unconfirmed (no Square call made).
    await expect(requestRefund({ orderId: id, amountCents: 999 }, { fetchFn: fakeSquareRefund("COMPLETED", calls) })).rejects.toThrow(/unconfirmed refund of 1500/);
    await requestRefund({ orderId: id }, { fetchFn: fakeSquareRefund("COMPLETED", calls) });
    expect(calls).toHaveLength(2);
    expect(calls[1].idempotency_key).toBe(calls[0].idempotency_key);
    expect(calls[1].amount_money.amount).toBe(1500);
    rows = await db.select().from(refunds).where(eq(refunds.orderId, id));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("completed");
    expect((await getOrder(id)).refundedCents).toBe(1500);
  });

  it("a definitive Square rejection (4xx) releases the reservation", async () => {
    const { id } = await paidOrderFor();
    const reject = (async () => respond(400, { errors: [{ code: "INVALID_REQUEST_ERROR" }] })) as unknown as typeof fetch;
    await expect(requestRefund({ orderId: id, amountCents: 500 }, { fetchFn: reject })).rejects.toThrow(/rejected/);
    const rows = await db.select().from(refunds).where(eq(refunds.orderId, id));
    expect(rows.map((r) => r.status)).toEqual(["failed"]);
    await requestRefund({ orderId: id }, { fetchFn: fakeSquareRefund("COMPLETED", []) }); // full 6400 still refundable
    expect((await getOrder(id)).refundedCents).toBe(6400);
  });

  it("a refund webhook that lands before the write-back attaches to the reserved row (no double reservation)", async () => {
    const { id, paymentId } = await paidOrderFor();
    const squareRefundId = "rf-race-" + id;
    const racing = (async () => {
      const hook = await postEvent(refundEvent(squareRefundId, paymentId, 2500, "COMPLETED"));
      expect(hook.status).toBe(200);
      return respond(200, { refund: { id: squareRefundId, status: "PENDING" } });
    }) as unknown as typeof fetch;
    await requestRefund({ orderId: id, amountCents: 2500 }, { fetchFn: racing });
    const rows = await db.select().from(refunds).where(eq(refunds.orderId, id));
    expect(rows).toHaveLength(1);
    expect([rows[0].squareRefundId, rows[0].status]).toEqual([squareRefundId, "completed"]); // PENDING response did not regress it
    const o = await getOrder(id);
    expect([o.paymentStatus, o.refundedCents]).toEqual(["partially_refunded", 2500]);
  });
});

describe("PR #5 review fixes: orders, settings, customers", () => {
  it("cancelling an awaiting-payment order deactivates its Square link; failure is recorded, order stays cancelled", async () => {
    const order = await placeOrder();
    await linkToSquare(order.id, "pl-cancel-" + order.id);
    // Deactivation must fail closed into a recorded follow-up without
    // rolling the cancellation back. The tRPC paths use the default fetch,
    // so stub Square to unreachable (503) — otherwise this calls the real
    // Square API and the outcome depends on sandbox reachability/token.
    // Test-only stub; production fetch unchanged.
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => respond(503, {})) as unknown as typeof fetch;
    let res: any, retry: any;
    try {
      res = await asOwner().admin.orders.updateStatus({ id: order.id, status: "cancelled" });
      // Owner retry is available and idempotent.
      retry = await asOwner().payment.deactivatePaymentLink({ orderId: order.id });
    } finally {
      globalThis.fetch = realFetch;
    }
    expect(res.status).toBe("cancelled");
    expect(res.paymentLinkDeactivation).toBe("failed");
    expect((await getOrder(order.id)).status).toBe("cancelled");
    const receipts = await db.select().from(outboundReceipts).where(eq(outboundReceipts.relatedId, order.id));
    expect(receipts.some((r) => r.kind === "square_payment_link" && r.status === "failed")).toBe(true);
    const notes = await db.select().from(ownerNotifications).where(eq(ownerNotifications.relatedId, order.id));
    expect(notes.some((n) => n.title.includes("still live"))).toBe(true);
    expect(retry.outcome).toBe("failed");
    await expect(asCustomer().payment.deactivatePaymentLink({ orderId: order.id })).rejects.toThrow();
  });

  it("writes the audit row with the status change, and the audit log can be filtered", async () => {
    const order = await placeOrder();
    await asOwner().admin.orders.updateStatus({ id: order.id, status: "cancelled" });
    const logs = await asOwner().admin.auditLogs({ limit: 50, offset: 0, action: "UPDATE_ORDER_STATUS" });
    const mine = logs.find((l) => l.entityId === order.id);
    // MariaDB stores JSON as LONGTEXT (string); MySQL 8 returns an object.
    const changes = typeof mine?.changes === "string" ? JSON.parse(mine.changes) : mine?.changes;
    expect(changes).toEqual({ from: "pending", to: "cancelled" });
    expect(logs.every((l) => l.action === "UPDATE_ORDER_STATUS")).toBe(true);
    expect(await asOwner().admin.auditLogActions()).toContain("UPDATE_ORDER_STATUS");
  });

  it("order search treats only an all-digit term as an order id", async () => {
    const order = await placeOrder();
    const list = await asOwner().admin.orders.list({ search: "nobody" + order.id + "@nowhere.test", limit: 50, offset: 0 });
    expect(list.rows.some((r) => r.id === order.id)).toBe(false);
    const byId = await asOwner().admin.orders.list({ search: "#" + order.id, limit: 50, offset: 0 });
    expect(byId.rows.some((r) => r.id === order.id)).toBe(true);
  });

  it("an empty ops_settings row fails closed", async () => {
    await setSettings("");
    expect(await isPaymentsPaused()).toBe(true);
  });

  it("mistyped or array settings fail closed (AI off, payments paused)", async () => {
    await setSettings({ settingsVersion: 2, aiEnabled: "false", paymentsKillSwitch: false, modes: { website: "auto" } });
    let s = await getSettings();
    expect([s.aiEnabled, s.paymentsKillSwitch, s.modes.website]).toEqual([false, true, "draft"]);
    await setSettings([]);
    expect(await isPaymentsPaused()).toBe(true);
    await setSettings({ settingsVersion: 2, modes: { website: "yes" } });
    s = await getSettings();
    expect(s.paymentsKillSwitch).toBe(true);
  });

  it("legacy settings with website/phone AUTO are downgraded to DRAFT until the owner opts in again", async () => {
    await setSettings({ modes: { website: "auto", phone: "auto", email: "auto" } });
    const legacy = await getSettings();
    expect([legacy.modes.website, legacy.modes.phone, legacy.modes.email]).toEqual(["draft", "draft", "auto"]);
    await asOwner().ops.updateSettings({ modes: { website: "auto" } });
    expect((await getSettings()).modes.website).toBe("auto");
  });

  it("checkout from the cart removes only the ordered quantity", async () => {
    const buyer = await insertUser("it-cart-" + randomUUID().slice(0, 6), "user");
    const asBuyer = () => appRouter.createCaller(ctx(buyer));
    const r: any = await db.insert(products).values({ name: "Second Placeholder", basePrice: "10.00", status: "active", sku: "IT-2-" + randomUUID().slice(0, 6) });
    const otherProduct = Number(r[0].insertId);
    await asBuyer().cart.addItem({ productId, quantity: 3 });
    await asBuyer().cart.addItem({ productId: otherProduct, quantity: 1 });
    await asBuyer().orders.create({ items: [{ productId, quantity: 1 }], shippingAddress: ADDRESS, fromCart: true });
    const left = await asBuyer().cart.getItems();
    expect(left.map((i: any) => [i.productId, i.quantity]).sort()).toEqual([[productId, 2], [otherProduct, 1]].sort());
  });

  it("concurrent first requests create exactly one customer row", async () => {
    const u = await insertUser("it-race-" + randomUUID().slice(0, 6), "user");
    const [a, b, c] = await Promise.all([getOrCreateCustomer(u.id), getOrCreateCustomer(u.id), getOrCreateCustomer(u.id)]);
    expect(new Set([a!.id, b!.id, c!.id]).size).toBe(1);
    expect(await db.select().from(customers).where(eq(customers.userId, u.id))).toHaveLength(1);
  });
});

describe("backend integration: settings checkout, personalization, tracking, contact", () => {
  it("pickup order needs no address and charges no fulfillment fee", async () => {
    const order: any = await asCustomer().orders.create({
      fulfillmentMethod: "pickup",
      contactEmail: "buyer@example.test",
      items: [{ productId, quantity: 1 }],
    });
    const row = await getOrder(order.id);
    expect(row.fulfillmentMethod).toBe("pickup");
    expect(row.shippingAddressId).toBeNull();
    expect(row.shippingCost).toBe("0.00");
    expect(row.total).toBe("27.00"); // 25 + 0 pickup + 2 tax
    expect(order.totals.fulfillmentCents).toBe(0);
  });

  it("delivery outside the owner area is rejected; inside charges the delivery fee", async () => {
    await expect(
      asCustomer().orders.create({
        fulfillmentMethod: "delivery",
        contactEmail: "buyer@example.test",
        shippingAddress: { ...ADDRESS, city: "Pensacola", state: "FL", postalCode: "32501" },
        items: [{ productId, quantity: 1 }],
      }),
    ).rejects.toThrow(/outside the local delivery area/);
    const order: any = await asCustomer().orders.create({
      fulfillmentMethod: "delivery",
      contactEmail: "buyer@example.test",
      shippingAddress: ADDRESS,
      items: [{ productId, quantity: 1 }],
    });
    expect((await getOrder(order.id)).shippingCost).toBe("5.00");
  });

  it("variant choice is required and personalization is priced and preserved", async () => {
    const r: any = await db.insert(products).values({
      name: "Variant Tee", basePrice: "20.00", status: "active",
      sku: "IT-VAR-" + randomUUID().slice(0, 6), isCustomizable: true,
    });
    const variantProductId = Number(r[0].insertId);
    const v: any = await db.insert(productVariants).values({
      productId: variantProductId, name: "Large / Cream", size: "L", color: "Cream",
      material: "Cotton", priceModifier: "2.00", stock: 5, status: "active",
    });
    const variantId = Number(v[0].insertId);
    await expect(
      asCustomer().orders.create({
        contactEmail: "buyer@example.test", shippingAddress: ADDRESS,
        items: [{ productId: variantProductId, quantity: 1 }],
      }),
    ).rejects.toThrow(/Choose a size\/color\/material option/);
    await expect(
      asCustomer().orders.create({
        contactEmail: "buyer@example.test", shippingAddress: ADDRESS,
        items: [{ productId: variantProductId, variantId, quantity: 1, personalization: { nameAddOn: true } }],
      }),
    ).rejects.toThrow(/Enter the name to print/);
    const order: any = await asCustomer().orders.create({
      contactEmail: "buyer@example.test", shippingAddress: ADDRESS,
      items: [{
        productId: variantProductId, variantId, quantity: 1,
        personalization: { nameAddOn: true, text: "Heather" },
      }],
    });
    const [item] = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    const personalization = typeof item.personalization === "string"
      ? JSON.parse(item.personalization) : item.personalization;
    const snapshot = typeof item.variantSnapshot === "string"
      ? JSON.parse(item.variantSnapshot) : item.variantSnapshot;
    expect(personalization).toMatchObject({ text: "Heather", nameAddOn: true });
    expect(snapshot).toMatchObject({ size: "L", color: "Cream", material: "Cotton" });
    expect(item.pricePerUnit).toBe("28.00"); // 20 + 2 variant + 6 name add-on
  });

  it("unconfirmed store rules block checkout plainly", async () => {
    await setStoreSettings(null);
    await expect(placeOrder(1)).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
  });

  it("tracking requires the checkout contact and leaks nothing on mismatch", async () => {
    const order: any = await placeOrder(1);
    const tracked = await asOther().orders.track({
      orderNumber: order.orderNumber, contact: "BUYER@example.test",
    });
    expect(tracked.orderNumber).toBe(order.orderNumber);
    expect(tracked.timeline.length).toBeGreaterThan(0);
    expect(JSON.stringify(tracked)).not.toContain("buyer@example.test");
    await expect(
      asOther().orders.track({ orderNumber: order.orderNumber, contact: "wrong@example.test" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      asOther().orders.track({ orderNumber: "ORD-DOES-NOT-EXIST", contact: "buyer@example.test" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("contact intake persists a ticket with honest alert status", async () => {
    const result = await asOther().support.contact({
      name: "Sam Buyer",
      email: "sam@example.test",
      message: "Question about my order",
      orderNumber: "ORD-UNKNOWN",
    });
    expect(result.ticketNumber).toMatch(/^TKT-/);
    // No Resend/Twilio provider in the integration env: explicit state.
    expect(result.alertStatus).toBe("not_configured");
    expect(result.message).toMatch(/not configured/);
    const [ticket] = await db.select().from(supportTickets)
      .where(eq(supportTickets.ticketNumber, result.ticketNumber));
    expect(ticket.contactName).toBe("Sam Buyer");
    expect(ticket.contactEmail).toBe("sam@example.test");
    expect(ticket.orderId).toBeNull(); // unverified order number is not linked
    const inbox = await asOwner().support.listAllTickets({ limit: 50, offset: 0 });
    expect(inbox.tickets.some((t: any) => t.ticketNumber === result.ticketNumber)).toBe(true);
  });
});

describe("cumulative variant stock and made-to-order variants", () => {
  it("enforces combined quantities at pricing, order creation and checkout while allowing zero and null stock", async () => {
    const createdProduct: any = await db.insert(products).values({
      name: "Stock Tee", basePrice: "20.00", status: "active",
      sku: "IT-STOCK-" + randomUUID(), isCustomizable: true,
    });
    const pid = Number(createdProduct[0].insertId);
    async function addVariant(name: string, stock: number | null) {
      const v: any = await db.insert(productVariants).values({
        productId: pid, name, priceModifier: "0.00", stock, status: "active",
      });
      return Number(v[0].insertId);
    }
    const tracked = await addVariant("Tracked", 3);
    const other = await addVariant("Other", 3);
    const zero = await addVariant("Zero", 0);
    const untracked = await addVariant("Null", null);
    const line = (variantId: number, quantity: number, text?: string) => ({
      productId: pid, variantId, quantity,
      ...(text ? { personalization: { selected: true, text } } : {}),
    });
    const create = (items: ReturnType<typeof line>[]) => asCustomer().orders.create({
      items, shippingAddress: ADDRESS, contactEmail: "buyer@example.test",
    });

    await expect(priceItems([line(tracked, 2), line(tracked, 2)])).rejects.toMatchObject({
      code: "BAD_REQUEST", message: expect.stringContaining("Only 3 left of Stock Tee (Tracked)"),
    });
    await expect(priceItems([line(tracked, 1), line(tracked, 2)])).resolves.toHaveLength(2);
    await expect(priceItems([line(tracked, 3), line(other, 3)])).resolves.toHaveLength(2);

    const before = await db.select().from(orders);
    await expect(create([line(tracked, 2, "One"), line(tracked, 2, "Two")]))
      .rejects.toThrow(/Only 3 left of Stock Tee/);
    expect(await db.select().from(orders)).toHaveLength(before.length);

    for (const v of [zero, untracked]) {
      await expect(priceItems([line(v, 2), line(v, 3)])).resolves.toHaveLength(2);
      const order = await create([line(v, 2, "One"), line(v, 3, "Two")]);
      expect(await db.select().from(orderItems).where(eq(orderItems.orderId, order.id))).toHaveLength(2);
    }

    const order = await create([line(tracked, 1, "One"), line(tracked, 2, "Two")]);
    const previousEnv = { ...process.env };
    const realFetch = globalThis.fetch;
    const requests: string[] = [];
    try {
      process.env.PAYMENT_MODE = "square";
      process.env.SQUARE_ENVIRONMENT = "sandbox";
      process.env.SQUARE_ACCESS_TOKEN = "integration-test-not-a-token";
      process.env.SQUARE_LOCATION_ID = "test-location";
      globalThis.fetch = (async (url: any) => {
        requests.push(String(url));
        throw new Error("Unexpected external request");
      }) as typeof fetch;
      await db.update(productVariants).set({ stock: 2 }).where(eq(productVariants.id, tracked));
      await expect(asCustomer().payment.createCheckout({ orderId: order.id }))
        .rejects.toThrow(/Only 2 left of Stock Tee/);
      expect(requests).toEqual([]);
    } finally {
      process.env = previousEnv;
      globalThis.fetch = realFetch;
    }
  });
});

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
import { getDb } from "./db";
import { handleSquareWebhook } from "./webhook";
import { requestRefund, isPaymentsPaused } from "./payments";
import type { TrpcContext } from "./_core/context";
import {
  users, products, orders, refunds, heldWebhookEvents, processedWebhookEvents, systemSettings, cartItems, addresses, inboxMessages,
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
async function linkToSquare(orderId: number) {
  const squareOrderId = "sq-order-" + orderId + "-" + randomUUID().slice(0, 8);
  await db.update(orders).set({ paymentProvider: "square", paymentStatus: "awaiting_payment", squareOrderId }).where(eq(orders.id, orderId));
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
beforeEach(async () => {
  await setSettings(null); // defaults: payments live, every channel DRAFT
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

  it("refuses unsigned events and amount mismatches", async () => {
    const order = await placeOrder();
    const sq = await linkToSquare(order.id);
    expect((await postEvent(paymentEvent(sq, 6400), false)).status).toBe(401);
    expect((await postEvent(paymentEvent(sq, 100))).json.outcome).toBe("amount_mismatch");
    expect((await getOrder(order.id)).paymentStatus).toBe("awaiting_payment");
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
    await expect(asCustomer().payment.createCheckout({ orderId: second.id })).rejects.toThrow();
  });

  it("still lets a pending order check out (demo mode records, never charges)", async () => {
    const order = await placeOrder();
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
  it("rejects an order item that points at a missing order", async () => {
    const { orderItems } = await import("../drizzle/schema");
    await expect(db.insert(orderItems).values({ orderId: 999999, productId, quantity: 1, pricePerUnit: "1.00", totalPrice: "1.00" })).rejects.toThrow();
    // and a cart item for a missing cart
    await expect(db.insert(cartItems).values({ cartId: 999999, productId, quantity: 1, priceAtTime: "1.00" })).rejects.toThrow();
  });
});

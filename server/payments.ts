/**
 * Payment-side services shared by the Square webhook, checkout, refunds and
 * the owner's replay control. All order state changes go through the rules
 * in ./orderState so a late, duplicate or replayed event can never move an
 * order backwards (C1, C2, H1, H9).
 */
import { randomUUID } from "crypto";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "./db";
import { orders, processedWebhookEvents, heldWebhookEvents, refunds } from "../drizzle/schema";
import { toCents } from "./pricing";
import { squareBaseUrl, SQUARE_VERSION, createSquareRefund, SquareRefundError } from "./square";
import { getSettings, addReceipt, notifyOwner } from "./opsStore";
import { paymentsKillSwitchEnv } from "./phase4";
import {
  PAYABLE_PAYMENT_STATUSES,
  canMarkPaid,
  deriveRefundState,
  refundableRemainder,
  mapSquareRefundStatus,
  canUpdateRefundStatus,
} from "./orderState";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

/** H9: fail CLOSED. Any error reading settings is treated as "paused". */
export async function isPaymentsPaused(): Promise<boolean> {
  if (paymentsKillSwitchEnv()) return true;
  try {
    const s = await getSettings();
    return !!s.paymentsKillSwitch;
  } catch (err) {
    console.error("[payments] settings unreadable - treating payments as PAUSED", err);
    return true;
  }
}

export function isDuplicateKeyError(err: unknown): boolean {
  let e: any = err;
  for (let i = 0; i < 4 && e; i++) {
    if (e.code === "ER_DUP_ENTRY" || e.errno === 1062) return true;
    e = e.cause;
  }
  return false;
}

export type SquareEventOutcome =
  | "duplicate"
  | "marked_paid"
  | "already_paid"
  | "ignored_state"
  | "amount_mismatch"
  | "order_not_found"
  | "refund_recorded"
  | "ignored";

export interface SquareEventDeps { fetchFn?: typeof fetch }

/**
 * Resolve our order for a Square order id. Returns null only when the order is
 * confirmed missing (Square 404, no reference_id, or no matching row). A
 * transient lookup failure THROWS so the webhook answers non-2xx, nothing is
 * recorded as processed, and Square retries the delivery.
 */
async function findInternalOrder(db: Db, squareOrderId: string, deps: SquareEventDeps = {}) {
  const bySquareId = await db.select().from(orders).where(eq(orders.squareOrderId, squareOrderId)).limit(1);
  if (bySquareId[0]) return bySquareId[0];
  const token = process.env.SQUARE_ACCESS_TOKEN;
  if (!token) return null;
  const fetchFn = deps.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(squareBaseUrl() + "/v2/orders/" + encodeURIComponent(squareOrderId), {
      headers: { Authorization: "Bearer " + token, "Square-Version": SQUARE_VERSION },
    });
  } catch (err) {
    throw new Error("Square order lookup failed (network); will retry: " + String((err as Error)?.message ?? err).slice(0, 200));
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Square order lookup failed (" + res.status + "); will retry");
  const data: any = await res.json().catch(() => ({}));
  const ref = data.order?.reference_id;
  const internalId = ref ? parseInt(ref, 10) : NaN;
  if (!Number.isInteger(internalId)) return null;
  const rows = await db.select().from(orders).where(eq(orders.id, internalId)).limit(1);
  return rows[0] ?? null;
}

/**
 * Apply one verified Square event exactly once. The processedWebhookEvents
 * row is inserted inside the same transaction as the order update, so a
 * crash rolls both back and Square's retry is processed cleanly, while a
 * duplicate delivery hits the unique key and is a no-op.
 */
export async function processSquareEvent(db: Db, event: any, deps: SquareEventDeps = {}): Promise<SquareEventOutcome> {
  const eventId: string | undefined = event?.event_id;
  const type: string = event?.type ?? "";
  if (eventId) {
    const seen = await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, eventId)).limit(1);
    if (seen.length) return "duplicate";
  }

  // Resolve the order outside the transaction (may call Square's API).
  let target: { id: number } | null = null;
  const payment = event?.data?.object?.payment;
  const refund = event?.data?.object?.refund;
  if ((type === "payment.created" || type === "payment.updated") && payment?.order_id) {
    target = await findInternalOrder(db, payment.order_id, deps);
  }

  try {
    return await db.transaction(async (tx) => {
      if (eventId) await tx.insert(processedWebhookEvents).values({ provider: "square", eventId });

      if (type === "payment.created" || type === "payment.updated") {
        if (payment?.status !== "COMPLETED" || !payment.order_id) return "ignored" as const;
        if (!target) return "order_not_found" as const;
        const [order] = await tx.select().from(orders).where(eq(orders.id, target.id)).for("update");
        if (!order) return "order_not_found" as const;
        if (order.squarePaymentId && order.squarePaymentId === payment.id && order.paymentStatus !== "unpaid" && order.paymentStatus !== "awaiting_payment")
          return "already_paid" as const;
        if (!canMarkPaid(order)) {
          await notifyIgnoredPayment(order, payment.id);
          return "ignored_state" as const;
        }
        const amount = payment.amount_money?.amount;
        const currency = payment.amount_money?.currency;
        if (currency !== "USD" || amount !== toCents(order.total)) {
          console.error("[Square webhook] amount/currency mismatch for order " + order.id + ": got " + amount + " " + currency + ", expected " + toCents(order.total) + " USD - NOT marking paid");
          return "amount_mismatch" as const;
        }
        // C2: conditional, forward-only update. A late/duplicate payment.updated
        // for a shipped, refunded or cancelled order changes nothing.
        const res: any = await tx
          .update(orders)
          .set({ status: "confirmed", paymentProvider: "square", paymentStatus: "paid", squarePaymentId: payment.id,
            squareOrderId: payment.order_id, paidAt: new Date(), updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), eq(orders.status, "pending"), inArray(orders.paymentStatus, PAYABLE_PAYMENT_STATUSES)));
        const affected = Number(res?.[0]?.affectedRows ?? res?.affectedRows ?? 0);
        if (affected === 0) {
          // Row is locked FOR UPDATE, so this only happens if canMarkPaid and the SQL guard ever disagree.
          await notifyIgnoredPayment(order, payment.id);
          return "ignored_state" as const;
        }
        return "marked_paid" as const;
      }

      if ((type === "refund.created" || type === "refund.updated") && refund?.id) {
        await applyRefundUpdate(tx as unknown as Db, refund);
        return "refund_recorded" as const;
      }
      return "ignored" as const;
    });
  } catch (err) {
    // Only an already-recorded event id is a duplicate. Any other unique-key
    // conflict (e.g. two refund events racing on squareRefundId) rolls back
    // and is rethrown so the webhook answers 500 and Square redelivers.
    if (isDuplicateKeyError(err) && eventId) {
      const seen = await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, eventId)).limit(1);
      if (seen.length) return "duplicate";
    }
    throw err;
  }
}

/**
 * A completed payment that will not be applied: the order is cancelled,
 * refunded, already paid by a different payment, or otherwise not payable.
 * Money may have been taken twice, so the owner is always told.
 */
async function notifyIgnoredPayment(order: { id: number; status: string | null; paymentStatus: string | null; squarePaymentId: string | null }, paymentId: string) {
  const second = !!order.squarePaymentId && order.squarePaymentId !== paymentId;
  const why = second ? "already paid by payment " + order.squarePaymentId : "is " + order.status + " / " + order.paymentStatus;
  await notifyOwner("payments", "Unapplied Square payment for order #" + order.id,
    "Square reported a completed payment (" + paymentId + ") for an order that " + why + ". It was NOT applied. Review and refund in Square if needed.",
    "order", order.id).catch(() => {});
}

/** Upsert a refund row from Square's refund object and re-derive the order state. */
export async function applyRefundUpdate(db: Db, refund: any) {
  const next = mapSquareRefundStatus(refund.status);
  let [row] = await db.select().from(refunds).where(eq(refunds.squareRefundId, refund.id)).limit(1);
  let orderId: number | undefined = row?.orderId;
  if (!row) {
    if (!refund.payment_id) return;
    const [order] = await db.select().from(orders).where(eq(orders.squarePaymentId, refund.payment_id)).limit(1);
    if (!order) return;
    orderId = order.id;
    // The webhook can beat requestRefund's own write-back: attach it to the
    // owner's reserved attempt (same order + amount, no Square id yet)
    // instead of inserting a second row that double-reserves the cents.
    const amountCents = Number(refund.amount_money?.amount ?? 0);
    const [reservedRow] = await db.select().from(refunds)
      .where(and(eq(refunds.orderId, order.id), eq(refunds.status, "pending"), isNull(refunds.squareRefundId), eq(refunds.amountCents, amountCents)))
      .orderBy(asc(refunds.id)).limit(1);
    if (reservedRow) {
      await db.update(refunds).set({ squareRefundId: refund.id, ...(next !== "pending" ? { status: next } : {}), updatedAt: new Date() })
        .where(eq(refunds.id, reservedRow.id));
      await recomputeOrderRefundState(db, order.id);
      return;
    }
    // Refund issued outside the app (e.g. Square dashboard): record it.
    await db.insert(refunds).values({
      orderId: order.id,
      idempotencyKey: ("sq-" + refund.id).slice(0, 45),
      squareRefundId: refund.id,
      amountCents: Number(refund.amount_money?.amount ?? 0),
      status: next,
      actor: "square",
    });
  } else if (canUpdateRefundStatus(row.status, next)) {
    await db.update(refunds).set({ status: next, updatedAt: new Date() }).where(eq(refunds.id, row.id));
  }
  if (orderId) await recomputeOrderRefundState(db, orderId);
}

export async function recomputeOrderRefundState(db: Db, orderId: number) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return;
  if (!["paid", "partially_refunded", "refunded"].includes(order.paymentStatus ?? "")) return;
  const [agg] = await db
    .select({ cents: sql<string>`coalesce(sum(${refunds.amountCents}), 0)` })
    .from(refunds)
    .where(and(eq(refunds.orderId, orderId), eq(refunds.status, "completed")));
  const next = deriveRefundState({ status: order.status, paymentStatus: order.paymentStatus, totalCents: toCents(order.total) }, Number(agg?.cents ?? 0));
  await db.update(orders).set({ status: next.status as any, paymentStatus: next.paymentStatus, refundedCents: next.refundedCents, updatedAt: new Date() })
    .where(eq(orders.id, orderId));
}

/** C1: persist the full verified payload while payments are paused. */
export async function holdSquareEvent(db: Db, event: any, rawBody: string): Promise<"held" | "duplicate"> {
  const eventId: string = event?.event_id ?? "noid-" + randomUUID();
  try {
    await db.insert(heldWebhookEvents).values({ provider: "square", eventId, eventType: String(event?.type ?? "unknown").slice(0, 100), payload: rawBody, status: "held" });
    return "held";
  } catch (err) {
    if (isDuplicateKeyError(err)) return "duplicate";
    throw err;
  }
}

/** C1: replay held events through the same idempotent handler. */
export async function replayHeldSquareEvents(): Promise<{ replayed: number; failed: number; outcomes: Record<string, number> }> {
  if (await isPaymentsPaused()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Payments are still paused; lift the kill switch first" });
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  // Failed replays are retried too: processSquareEvent is idempotent per event id.
  const held = await db.select().from(heldWebhookEvents).where(inArray(heldWebhookEvents.status, ["held", "failed"])).orderBy(asc(heldWebhookEvents.id)).limit(500);
  let replayed = 0, failed = 0;
  const outcomes: Record<string, number> = {};
  for (const h of held) {
    try {
      const outcome = await processSquareEvent(db, JSON.parse(h.payload));
      outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
      await db.update(heldWebhookEvents).set({ status: "replayed", replayedAt: new Date(), lastError: null }).where(eq(heldWebhookEvents.id, h.id));
      replayed++;
    } catch (err) {
      failed++;
      await db.update(heldWebhookEvents).set({ status: "failed", lastError: String((err as Error)?.message ?? err).slice(0, 1000) }).where(eq(heldWebhookEvents.id, h.id));
    }
  }
  if (held.length) {
    await addReceipt({ kind: "square_webhook", channel: "square", status: failed ? "failed" : "sent", actor: "owner",
      detail: "Replayed " + replayed + " held event(s), " + failed + " failed" }).catch(() => {});
  }
  return { replayed, failed, outcomes };
}

export async function listHeldSquareEvents(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  return db.select({ id: heldWebhookEvents.id, eventId: heldWebhookEvents.eventId, eventType: heldWebhookEvents.eventType,
    status: heldWebhookEvents.status, lastError: heldWebhookEvents.lastError, createdAt: heldWebhookEvents.createdAt, replayedAt: heldWebhookEvents.replayedAt })
    .from(heldWebhookEvents).orderBy(asc(heldWebhookEvents.id)).limit(limit);
}

/**
 * H1: owner refund. Allowed up to the remaining refundable amount; the order
 * becomes refunded / partially_refunded only when Square reports COMPLETED
 * (synchronously here, or later via refund.updated).
 */
export async function requestRefund(input: { orderId: number; amountCents?: number }, deps: { fetchFn?: typeof fetch } = {}) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });
  const reserved = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
    if (!["paid", "partially_refunded"].includes(order.paymentStatus ?? "") || !order.squarePaymentId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Order has no completed Square payment to refund" });
    }
    const existing = await tx.select().from(refunds).where(eq(refunds.orderId, order.id));
    // An earlier attempt whose outcome Square never confirmed (timeout / 5xx)
    // stays reserved. Retrying re-sends it with the ORIGINAL idempotency key,
    // so Square can never create a second refund for the same request.
    const unconfirmed = existing.find((r) => r.status === "pending" && !r.squareRefundId && r.actor === "owner");
    if (unconfirmed) {
      if (input.amountCents !== undefined && input.amountCents !== unconfirmed.amountCents) {
        throw new TRPCError({ code: "CONFLICT", message: "An unconfirmed refund of " + unconfirmed.amountCents + " cents is still pending with Square; retry that amount first" });
      }
      return { refundRowId: unconfirmed.id, idempotencyKey: unconfirmed.idempotencyKey, amountCents: unconfirmed.amountCents,
        squarePaymentId: order.squarePaymentId, orderId: order.id, retry: true };
    }
    const remaining = refundableRemainder(toCents(order.total), existing);
    const amountCents = input.amountCents ?? remaining;
    if (amountCents <= 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing left to refund" });
    if (amountCents > remaining) throw new TRPCError({ code: "BAD_REQUEST", message: "Refund exceeds the remaining refundable amount (" + remaining + " cents)" });
    const idempotencyKey = randomUUID(); // 36 chars, unique per refund (Square limit 45)
    const r: any = await tx.insert(refunds).values({ orderId: order.id, idempotencyKey, amountCents, status: "pending", actor: "owner" });
    return { refundRowId: Number(r?.[0]?.insertId ?? 0), idempotencyKey, amountCents, squarePaymentId: order.squarePaymentId, orderId: order.id, retry: false };
  });

  let result: { refundId: string; status: string };
  try {
    result = await createSquareRefund({ squarePaymentId: reserved.squarePaymentId, amountCents: reserved.amountCents,
      orderId: reserved.orderId, idempotencyKey: reserved.idempotencyKey, fetchFn: deps.fetchFn });
  } catch (err) {
    if (err instanceof SquareRefundError && err.definitive) {
      // Square rejected it outright: release the reservation.
      await db.update(refunds).set({ status: "failed", updatedAt: new Date() })
        .where(and(eq(refunds.id, reserved.refundRowId), eq(refunds.status, "pending"), isNull(refunds.squareRefundId)));
      throw new TRPCError({ code: "BAD_GATEWAY" as any, message: "Square rejected the refund; nothing was changed on the order" });
    }
    // Ambiguous (timeout, network, 5xx): Square may have accepted it. Keep the
    // reservation so the cents stay committed; Square's refund webhook or a
    // retry with the same idempotency key settles it.
    console.error("[refund] outcome unknown for order " + reserved.orderId + "; reservation kept", err);
    throw new TRPCError({ code: "BAD_GATEWAY" as any, message: "Square did not confirm the refund. It stays reserved; retry to resend it safely with the same key, or wait for Square's update" });
  }
  const status = mapSquareRefundStatus(result.status);
  const [current] = await db.select().from(refunds).where(eq(refunds.id, reserved.refundRowId)).limit(1);
  try {
    await db.update(refunds).set({
      squareRefundId: result.refundId,
      // Never regress a status the webhook may already have finalised.
      ...(current && canUpdateRefundStatus(current.status, status) ? { status } : {}),
      updatedAt: new Date(),
    }).where(eq(refunds.id, reserved.refundRowId));
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    // The webhook already recorded this Square refund on its own row; drop our
    // reservation so the same cents are not counted twice.
    console.warn("[refund] Square refund " + result.refundId + " already recorded by webhook; releasing reservation " + reserved.refundRowId);
    await db.update(refunds).set({ status: "failed", updatedAt: new Date() }).where(eq(refunds.id, reserved.refundRowId));
  }
  await recomputeOrderRefundState(db, reserved.orderId);
  await addReceipt({ kind: "square_refund", channel: "square", target: String(reserved.orderId), status: "sent",
    providerId: result.refundId, actor: "owner", relatedType: "order", relatedId: reserved.orderId,
    detail: "Refund " + reserved.amountCents + " cents (" + result.status + ")" }).catch(() => {});
  return { success: true, refundId: result.refundId, status: result.status, amountCents: reserved.amountCents };
}

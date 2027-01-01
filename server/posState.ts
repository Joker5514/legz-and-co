/**
 * POS paid-state transitions shared by the POS service and the Square
 * webhook. Forward-only, exact-amount, idempotent: a late, duplicate, or
 * out-of-order signal can never move a paid sale backwards.
 */
import { and, eq } from "drizzle-orm";
import { orders } from "../drizzle/schema";
import { toCents } from "./pricing";
import { canMarkPaid, payablePaymentStatusPredicate, pendingStatusPredicate } from "./orderState";
import type { getDb } from "./db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

/** Mark a POS order paid, forward-only + exact amount (shared by all signals). */
export async function markPosOrderPaid(
  db: Db,
  order: { id: number; status: string | null; paymentStatus: string | null; total: string },
  payment: { paymentId: string; amountCents: number; squareOrderId?: string | null },
): Promise<"marked_paid" | "already_paid" | "ignored_state" | "amount_mismatch"> {
  if (payment.amountCents !== toCents(order.total)) return "amount_mismatch";
  if (order.paymentStatus === "paid") return "already_paid";
  if (!canMarkPaid(order)) return "ignored_state";
  const res: any = await db.update(orders).set({
    status: "confirmed",
    paymentProvider: "square",
    paymentStatus: "paid",
    squarePaymentId: payment.paymentId,
    ...(payment.squareOrderId ? { squareOrderId: payment.squareOrderId } : {}),
    paidAt: new Date(),
    updatedAt: new Date(),
  }).where(and(
    eq(orders.id, order.id),
    pendingStatusPredicate(orders.status),
    payablePaymentStatusPredicate(orders.paymentStatus),
  ));
  return Number(res?.[0]?.affectedRows ?? res?.affectedRows ?? 0) > 0 ? "marked_paid" : "ignored_state";
}

/**
 * Apply a Terminal checkout state (webhook + poll share this).
 * COMPLETED requires exact amount; CANCELED returns the sale to unpaid so
 * the owner can collect another way. Paid orders never move backwards.
 */
export async function applyTerminalCheckout(
  db: Db,
  order: { id: number; status: string | null; paymentStatus: string | null; total: string; squareTerminalCheckoutId?: string | null },
  checkout: { checkoutId: string; status: string; amountCents: number | null; currency: string | null; squareOrderId: string | null; paymentIds: string[] },
): Promise<"marked_paid" | "already_paid" | "ignored_state" | "amount_mismatch" | "cancelled" | "pending"> {
  if (order.squareTerminalCheckoutId && checkout.checkoutId !== order.squareTerminalCheckoutId) {
    return "ignored_state";
  }
  const status = checkout.status.toUpperCase();
  if (status === "COMPLETED") {
    if (checkout.currency !== "USD" || checkout.amountCents !== toCents(order.total)) {
      return "amount_mismatch";
    }
    const outcome = await markPosOrderPaid(db, order, {
      paymentId: checkout.paymentIds[0] ?? `terminal:${checkout.checkoutId}`,
      amountCents: checkout.amountCents,
      squareOrderId: checkout.squareOrderId,
    });
    if (outcome === "marked_paid" || outcome === "already_paid") {
      await db.update(orders).set({ squareTerminalStatus: status, updatedAt: new Date() })
        .where(eq(orders.id, order.id)).catch(() => {});
    }
    return outcome;
  }
  if (status === "CANCELED" || status === "CANCELLED") {
    if (order.paymentStatus === "paid") return "already_paid";
    await db.update(orders).set({
      squareTerminalStatus: status,
      paymentStatus: order.paymentStatus === "awaiting_payment" ? "unpaid" : order.paymentStatus,
      updatedAt: new Date(),
    }).where(and(eq(orders.id, order.id), payablePaymentStatusPredicate(orders.paymentStatus)));
    return "cancelled";
  }
  await db.update(orders).set({ squareTerminalStatus: status, updatedAt: new Date() })
    .where(eq(orders.id, order.id)).catch(() => {});
  return "pending";
}


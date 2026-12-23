/**
 * Order / payment state machine (C2, H2, H1).
 *
 * The state rules are unit-tested without a database and the same rules guard
 * the Square webhook, checkout, refunds and admin updates.
 */
import { eq, inArray, isNull, or } from "drizzle-orm";

export const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "processing",
  "shipped",
  "delivered",
  "cancelled",
  "refunded",
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = [
  "unpaid",
  "awaiting_payment",
  "paid",
  "partially_refunded",
  "refunded",
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Payment statuses from which a completed Square payment may mark an order paid. */
export const PAYABLE_PAYMENT_STATUSES: PaymentStatus[] = ["unpaid", "awaiting_payment"];

/**
 * Legacy pending orders may have paymentStatus NULL. Everywhere in the state
 * machine NULL means unpaid, so SQL guards must use IS NULL explicitly:
 * `paymentStatus IN (...)` never matches NULL.
 */
export function isPayablePaymentStatus(status: string | null | undefined): boolean {
  return status == null || PAYABLE_PAYMENT_STATUSES.includes(status as PaymentStatus);
}

/** Drizzle predicate matching pending status, including legacy NULL (= pending). */
export function pendingStatusPredicate(column: any) {
  return or(isNull(column), eq(column, "pending"));
}

/**
 * A completed Square payment arriving after the owner cancelled an
 * awaiting-payment order (webhook delayed past cancellation) must be
 * recovered as paid, not ignored: money was taken. Only cancelled orders
 * that never recorded a payment qualify; amount must still match exactly.
 */
export function canRecoverLatePayment(order: OrderLike): boolean {
  return order.status === "cancelled" && isPayablePaymentStatus(order.paymentStatus);
}

/** Drizzle predicate matching payable payment statuses, including legacy NULL. */
export function payablePaymentStatusPredicate(column: any) {
  return or(isNull(column), inArray(column, PAYABLE_PAYMENT_STATUSES));
}

/** Forward-only fulfilment ladder. cancelled/refunded are terminal. */
const FULFILMENT_RANK: Record<string, number> = {
  pending: 0,
  confirmed: 1,
  processing: 2,
  shipped: 3,
  delivered: 4,
};
const TERMINAL = new Set(["cancelled", "refunded"]);

export interface OrderLike {
  status: string | null;
  paymentStatus: string | null;
}

/** Checkout may start only for an open, unpaid order (H2). */
export function canStartCheckout(order: OrderLike): { ok: boolean; reason?: string } {
  const status = order.status ?? "pending";
  const pay = order.paymentStatus ?? "unpaid";
  if (status !== "pending") return { ok: false, reason: "Order is " + status + "; checkout is only available for pending orders" };
  if (!isPayablePaymentStatus(order.paymentStatus))
    return { ok: false, reason: "Order payment is " + pay + "; checkout is not available" };
  return { ok: true };
}

/** A completed payment may mark the order paid only from pending/unpaid (C2). */
export function canMarkPaid(order: OrderLike): boolean {
  return (order.status ?? "pending") === "pending" && isPayablePaymentStatus(order.paymentStatus);
}

/**
 * Admin / fulfilment status changes: forward-only along the ladder, never out
 * of a terminal state. "refunded" is never set by hand (refunds drive it).
 * "cancelled" is allowed only before shipping and only when no money is held
 * (unpaid or awaiting payment) - a paid order must be refunded instead. When
 * an awaiting-payment order is cancelled, the caller must deactivate its
 * Square payment link immediately after the status change commits.
 */
export function canTransitionOrderStatus(
  from: OrderLike,
  to: OrderStatus
): { ok: boolean; reason?: string } {
  const cur = from.status ?? "pending";
  const pay = from.paymentStatus ?? "unpaid";
  if (cur === to) return { ok: false, reason: "Order is already " + to };
  if (TERMINAL.has(cur)) return { ok: false, reason: "Order is " + cur + " (final)" };
  if (to === "refunded") return { ok: false, reason: "Refunded is set by completed refunds only" };
  if (to === "cancelled") {
    if ((FULFILMENT_RANK[cur] ?? 0) >= FULFILMENT_RANK.shipped) return { ok: false, reason: "Shipped orders cannot be cancelled" };
    if (pay === "paid" || pay === "partially_refunded") return { ok: false, reason: "Paid orders must be refunded, not cancelled" };
    if (pay !== "unpaid" && pay !== "awaiting_payment")
      return { ok: false, reason: "Order payment is " + pay + "; it cannot be cancelled" };
    return { ok: true };
  }
  if (cur === "pending" && pay !== "paid" && pay !== "partially_refunded")
    return { ok: false, reason: "Unpaid orders cannot move into fulfilment" };
  const a = FULFILMENT_RANK[cur];
  const b = FULFILMENT_RANK[to];
  if (a === undefined || b === undefined) return { ok: false, reason: "Unknown status" };
  if (b <= a) return { ok: false, reason: "Status can only move forward (" + cur + " -> " + to + " rejected)" };
  return { ok: true };
}

/** Refund bookkeeping (H1): only COMPLETED refunds count toward the order state. */
export function deriveRefundState(
  order: OrderLike & { totalCents: number },
  completedRefundCents: number
): { status: string; paymentStatus: string; refundedCents: number } {
  const status = order.status ?? "pending";
  const pay = order.paymentStatus ?? "unpaid";
  if (completedRefundCents <= 0) return { status, paymentStatus: pay, refundedCents: 0 };
  if (completedRefundCents >= order.totalCents)
    return { status: "refunded", paymentStatus: "refunded", refundedCents: completedRefundCents };
  return { status, paymentStatus: "partially_refunded", refundedCents: completedRefundCents };
}

/** Remaining refundable cents = total minus refunds that are pending or completed. */
export function refundableRemainder(totalCents: number, refunds: { amountCents: number; status: string }[]): number {
  const committed = refunds
    .filter((r) => r.status === "pending" || r.status === "completed")
    .reduce((s, r) => s + r.amountCents, 0);
  return Math.max(0, totalCents - committed);
}

/** Square refund status -> our row status. Completed/failed/rejected are final. */
export function mapSquareRefundStatus(s: string | undefined): "pending" | "completed" | "failed" | "rejected" {
  switch ((s ?? "").toUpperCase()) {
    case "COMPLETED": return "completed";
    case "FAILED": return "failed";
    case "REJECTED": return "rejected";
    default: return "pending";
  }
}
export function canUpdateRefundStatus(from: string, to: string): boolean {
  if (from === to) return false;
  return from === "pending"; // final states never change
}

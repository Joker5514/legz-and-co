import { describe, expect, it } from "vitest";
import {
  canStartCheckout, canMarkPaid, canTransitionOrderStatus, deriveRefundState,
  refundableRemainder, mapSquareRefundStatus, canUpdateRefundStatus,
  isPayablePaymentStatus, payablePaymentStatusPredicate, pendingStatusPredicate, canRecoverLatePayment,
} from "./orderState";
import { orders } from "../drizzle/schema";

describe("order state machine (C2/H2)", () => {
  it("allows checkout only for pending + unpaid/awaiting orders (H2)", () => {
    expect(canStartCheckout({ status: "pending", paymentStatus: "unpaid" }).ok).toBe(true);
    expect(canStartCheckout({ status: "pending", paymentStatus: "awaiting_payment" }).ok).toBe(true);
    // Legacy rows can have paymentStatus NULL; NULL means unpaid.
    expect(canStartCheckout({ status: "pending", paymentStatus: null }).ok).toBe(true);
    expect(canStartCheckout({ status: "refunded", paymentStatus: "refunded" }).ok).toBe(false);
    expect(canStartCheckout({ status: "cancelled", paymentStatus: "unpaid" }).ok).toBe(false);
    expect(canStartCheckout({ status: "confirmed", paymentStatus: "paid" }).ok).toBe(false);
    expect(canStartCheckout({ status: "pending", paymentStatus: "partially_refunded" }).ok).toBe(false);
  });

  it("treats NULL, unpaid and awaiting_payment as payable - and nothing else", () => {
    expect(isPayablePaymentStatus(null)).toBe(true);
    expect(isPayablePaymentStatus(undefined)).toBe(true);
    expect(isPayablePaymentStatus("unpaid")).toBe(true);
    expect(isPayablePaymentStatus("awaiting_payment")).toBe(true);
    expect(isPayablePaymentStatus("paid")).toBe(false);
    expect(isPayablePaymentStatus("partially_refunded")).toBe(false);
    expect(isPayablePaymentStatus("refunded")).toBe(false);
    // The SQL predicate must exist for conditional updates; `IN (...)` alone
    // would exclude NULL, so the helper adds an explicit IS NULL branch.
    expect(payablePaymentStatusPredicate(orders.paymentStatus)).toBeTruthy();
  });

  it("marks paid only from pending/unpaid - never from shipped or refunded (C2)", () => {
    expect(canMarkPaid({ status: "pending", paymentStatus: null })).toBe(true);
    expect(canMarkPaid({ status: "pending", paymentStatus: "awaiting_payment" })).toBe(true);
    expect(canMarkPaid({ status: "shipped", paymentStatus: "paid" })).toBe(false);
    expect(canMarkPaid({ status: "refunded", paymentStatus: "refunded" })).toBe(false);
    expect(canMarkPaid({ status: "confirmed", paymentStatus: "partially_refunded" })).toBe(false);
  });

  it("only moves fulfilment forward and never leaves a terminal state", () => {
    const paid = (status: string) => ({ status, paymentStatus: "paid" });
    expect(canTransitionOrderStatus(paid("confirmed"), "processing").ok).toBe(true);
    expect(canTransitionOrderStatus(paid("processing"), "shipped").ok).toBe(true);
    expect(canTransitionOrderStatus(paid("shipped"), "delivered").ok).toBe(true);
    expect(canTransitionOrderStatus(paid("shipped"), "confirmed").ok).toBe(false);
    expect(canTransitionOrderStatus(paid("delivered"), "processing").ok).toBe(false);
    expect(canTransitionOrderStatus({ status: "refunded", paymentStatus: "refunded" }, "shipped").ok).toBe(false);
    expect(canTransitionOrderStatus(paid("confirmed"), "refunded").ok).toBe(false); // refunds drive this
    expect(canTransitionOrderStatus({ status: "pending", paymentStatus: "unpaid" }, "shipped").ok).toBe(false);
    expect(canTransitionOrderStatus({ status: "pending", paymentStatus: "unpaid" }, "cancelled").ok).toBe(true);
    expect(canTransitionOrderStatus(paid("confirmed"), "cancelled").ok).toBe(false); // refund instead
    // Awaiting-payment orders can be cancelled; the caller deactivates the
    // Square payment link immediately after the status change commits.
    expect(canTransitionOrderStatus({ status: "pending", paymentStatus: "awaiting_payment" }, "cancelled").ok).toBe(true);
    expect(canTransitionOrderStatus({ status: "pending", paymentStatus: "refunded" }, "cancelled").ok).toBe(false);
  });
});

describe("refund bookkeeping (H1)", () => {
  it("derives partial and full refund state from COMPLETED refunds only", () => {
    const order = { status: "shipped", paymentStatus: "paid", totalCents: 6400 };
    expect(deriveRefundState(order, 0)).toEqual({ status: "shipped", paymentStatus: "paid", refundedCents: 0 });
    expect(deriveRefundState(order, 2000)).toEqual({ status: "shipped", paymentStatus: "partially_refunded", refundedCents: 2000 });
    expect(deriveRefundState(order, 6400)).toEqual({ status: "refunded", paymentStatus: "refunded", refundedCents: 6400 });
  });

  it("lets the owner refund the remainder after a partial refund", () => {
    expect(refundableRemainder(6400, [{ amountCents: 2000, status: "completed" }])).toBe(4400);
    expect(refundableRemainder(6400, [{ amountCents: 2000, status: "pending" }, { amountCents: 1000, status: "failed" }])).toBe(4400);
    expect(refundableRemainder(6400, [{ amountCents: 6400, status: "completed" }])).toBe(0);
  });

  it("maps Square refund statuses and never reopens a final refund", () => {
    expect(mapSquareRefundStatus("COMPLETED")).toBe("completed");
    expect(mapSquareRefundStatus("PENDING")).toBe("pending");
    expect(mapSquareRefundStatus("REJECTED")).toBe("rejected");
    expect(mapSquareRefundStatus("FAILED")).toBe("failed");
    expect(canUpdateRefundStatus("pending", "completed")).toBe(true);
    expect(canUpdateRefundStatus("completed", "pending")).toBe(false);
    expect(canUpdateRefundStatus("failed", "completed")).toBe(false);
  });
});

describe("legacy NULL status and late-payment recovery", () => {
  it("treats NULL status as pending for checkout and mark-paid", () => {
    expect(canStartCheckout({ status: null, paymentStatus: "unpaid" }).ok).toBe(true);
    expect(canMarkPaid({ status: null, paymentStatus: null })).toBe(true);
    expect(pendingStatusPredicate(orders.status)).toBeTruthy();
  });

  it("recovers completed payments only for cancelled, never-paid orders", () => {
    expect(canRecoverLatePayment({ status: "cancelled", paymentStatus: "awaiting_payment" })).toBe(true);
    expect(canRecoverLatePayment({ status: "cancelled", paymentStatus: null })).toBe(true);
    expect(canRecoverLatePayment({ status: "cancelled", paymentStatus: "paid" })).toBe(false);
    expect(canRecoverLatePayment({ status: "cancelled", paymentStatus: "refunded" })).toBe(false);
    expect(canRecoverLatePayment({ status: "pending", paymentStatus: "awaiting_payment" })).toBe(false);
    expect(canRecoverLatePayment({ status: "shipped", paymentStatus: "paid" })).toBe(false);
  });
});

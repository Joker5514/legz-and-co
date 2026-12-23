import { describe, expect, it } from "vitest";
import { paymentView, progressSteps } from "./orderConfirmationState";

const base = { status: "pending", mode: "square", paymentsPaused: false, refundedCents: 0 };

describe("paymentView (server state only)", () => {
  it("only 'paid' shows Payment received", () => {
    expect(paymentView({ ...base, paymentStatus: "paid" }).badge).toBe("Payment received");
    for (const p of ["awaiting_payment", "unpaid", "refunded", "partially_refunded", "weird"]) {
      expect(paymentView({ ...base, paymentStatus: p }).badge).not.toBe("Payment received");
    }
  });
  it("awaiting_payment (Square redirect, webhook not in) is pending, not confirmed", () => {
    const v = paymentView({ ...base, paymentStatus: "awaiting_payment" });
    expect(v.badge).toBe("Payment pending");
    expect(v.showProgress).toBe(false);
  });
  it("paused and demo orders say not charged", () => {
    expect(paymentView({ ...base, paymentStatus: "unpaid", paymentsPaused: true }).badge).toBe("Not charged");
    expect(paymentView({ ...base, paymentStatus: "unpaid", mode: "demo" }).badge).toBe("Not charged");
  });
  it("live unpaid orders show a failed payment", () => {
    expect(paymentView({ ...base, paymentStatus: "unpaid" }).tone).toBe("bad");
  });
  it("refund states are distinct", () => {
    expect(paymentView({ ...base, paymentStatus: "refunded" }).badge).toBe("Refunded");
    expect(paymentView({ ...base, paymentStatus: "partially_refunded" }).badge).toBe("Partly refunded");
  });
});

describe("progressSteps", () => {
  it("marks Paid done and Proof check current for a new order", () => {
    expect(progressSteps("confirmed").map((s) => s.state)).toEqual(["done", "on", "pending", "pending"]);
  });
  it("advances with the order status", () => {
    expect(progressSteps("processing").map((s) => s.state)).toEqual(["done", "done", "on", "pending"]);
    expect(progressSteps("delivered").map((s) => s.state)).toEqual(["done", "done", "done", "done"]);
  });
});

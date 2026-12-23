import type { Step } from "@/components/legz/CheckoutStepper";

export type PaymentView = {
  tone: "ok" | "warn" | "neutral" | "bad" | "info";
  badge: string;
  icon: "check" | "hourglass" | "circle" | "x" | "refund";
  title: string;
  body: string;
  /** Show production progress (only once the server says it's paid). */
  showProgress: boolean;
};

type Status = {
  paymentStatus: string;
  status: string | null;
  mode: string;
  paymentsPaused: boolean;
  refundedCents: number;
};

/**
 * Maps the SERVER's payment state to what the shopper sees. A Square redirect
 * to this page is never treated as proof of payment: only paymentStatus
 * "paid" (set by the verified webhook) shows "Payment received".
 */
export function paymentView(s: Status): PaymentView {
  switch (s.paymentStatus) {
    case "paid":
      return { tone: "ok", badge: "Payment received", icon: "check", title: "Thank you — we're on it.", body: "Your payment is confirmed and your order is in the queue.", showProgress: true };
    case "awaiting_payment":
      return { tone: "warn", badge: "Payment pending", icon: "hourglass", title: "Waiting for Square to confirm", body: "We haven't recorded a payment for this order yet. If you paid, it shows here once Square confirms. This page updates on its own, and you won't be charged twice.", showProgress: false };
    case "refunded":
      return { tone: "info", badge: "Refunded", icon: "refund", title: "This order was refunded", body: "The refund was sent back to your original payment method.", showProgress: false };
    case "partially_refunded":
      return { tone: "info", badge: "Partly refunded", icon: "refund", title: "Part of this order was refunded", body: "The refunded amount went back to your original payment method.", showProgress: true };
  }
  if (s.paymentsPaused)
    return { tone: "neutral", badge: "Not charged", icon: "circle", title: "Order saved — you have not been charged", body: "Online payments are paused right now. Your order is saved and the owner will follow up.", showProgress: false };
  if (s.mode === "demo")
    return { tone: "neutral", badge: "Not charged", icon: "circle", title: "Order saved — you have not been charged", body: "This site is in demo mode, so no payment was taken.", showProgress: false };
  return { tone: "bad", badge: "Payment not completed", icon: "x", title: "Payment didn't go through", body: "Your order is saved, but it hasn't been paid. You can finish paying below.", showProgress: false };
}

/** Production progress once paid. Labels follow mockup c07. */
export function progressSteps(orderStatus: string | null): Step[] {
  const order = ["Paid", "Proof check", "Printing", "Shipped"];
  const at: Record<string, number> = { pending: 1, confirmed: 1, processing: 2, shipped: 3, delivered: 4 };
  const cur = (orderStatus && Object.prototype.hasOwnProperty.call(at, orderStatus) ? at[orderStatus] : undefined) ?? 1;
  return order.map((label, i) => ({ label, state: i < cur ? "done" : i === cur ? "on" : "pending" }));
}

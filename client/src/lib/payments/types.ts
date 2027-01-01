/**
 * In-person payment collectors (owner POS).
 *
 * One interface, four ways to take money in person:
 *  - tap_to_pay:    Square Mobile Payments SDK in the native app only.
 *  - terminal:      Square Terminal hardware, server-driven checkout.
 *  - payment_link:  hosted Square checkout the customer opens (QR/link).
 *  - cash:          recorded by the owner, no processor.
 *
 * Collectors never decide the amount: the server prices the sale first and
 * the collector only collects that exact total. A collector that cannot run
 * here reports `available: false` with a plain reason — it never fakes a
 * charge.
 */
export type PosMethod = "tap_to_pay" | "terminal" | "payment_link" | "cash";

export interface PosSaleRef {
  orderId: number;
  orderNumber: string;
  totalCents: number;
}

export type CollectOutcome =
  | { status: "paid"; paymentId?: string }
  | { status: "pending"; detail: string } // e.g. terminal/link awaiting customer
  | { status: "unavailable"; reason: string }
  | { status: "cancelled"; reason?: string }
  | { status: "failed"; reason: string };

export interface PaymentCollector {
  method: PosMethod;
  label: string;
  /** Can this collector run in the current shell/device? Honest, no faking. */
  availability(): Promise<{ available: boolean; reason?: string }>;
}

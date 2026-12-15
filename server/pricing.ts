/**
 * Server-side pricing. Money in the DB schema is decimal(10,2) dollars;
 * all arithmetic here is integer cents to avoid float drift.
 * Clients submit only product/variant IDs + quantities — never money.
 */

export function toCents(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) throw new Error(`Invalid money value: ${value}`);
  return Math.round(n * 100);
}

export function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export interface PricedLine {
  productId: number;
  variantId?: number;
  quantity: number;
  unitCents: number;
  totalCents: number;
  name: string;
}

export interface OrderTotals {
  subtotalCents: number;
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
}

// Store policy (previously only in the client — now enforced server-side):
// free shipping over $100, otherwise $10 flat; 8% tax on subtotal.
export const FREE_SHIPPING_THRESHOLD_CENTS = 10_000;
export const FLAT_SHIPPING_CENTS = 1_000;
export const TAX_RATE = 0.08;

/**
 * M7: the customer-facing shipping/tax sentence is generated from the same
 * constants computeTotals uses, so the AI can't promise something checkout
 * doesn't charge. (Threshold and rates are owner decisions - TODO(owner).)
 */
export function shippingPolicyText(): string {
  const dollars = (c: number) => "$" + (c / 100).toFixed(2).replace(/\.00$/, "");
  return `Shipping is ${dollars(FLAT_SHIPPING_CENTS)}.00 on orders of ${dollars(FREE_SHIPPING_THRESHOLD_CENTS)} or less and free on orders over ${dollars(FREE_SHIPPING_THRESHOLD_CENTS)}. Tax is calculated at checkout (${Math.round(TAX_RATE * 1000) / 10}%).`;
}

export function computeTotals(lines: PricedLine[]): OrderTotals {
  if (lines.length === 0) throw new Error("Order must contain at least one item");
  let subtotalCents = 0;
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1) {
      throw new Error("Quantity must be a positive integer");
    }
    if (line.unitCents < 0) throw new Error("Unit price cannot be negative");
    subtotalCents += line.unitCents * line.quantity;
  }
  const shippingCents =
    subtotalCents > FREE_SHIPPING_THRESHOLD_CENTS ? 0 : FLAT_SHIPPING_CENTS;
  const taxCents = Math.round(subtotalCents * TAX_RATE);
  const discountCents = 0; // no client-supplied discounts, ever
  return {
    subtotalCents,
    shippingCents,
    taxCents,
    discountCents,
    totalCents: subtotalCents + shippingCents + taxCents - discountCents,
  };
}

/** Ownership guard: throws unless the record belongs to the customer (or admin). */
export function assertOwnership(
  recordCustomerId: number | null | undefined,
  customerId: number,
  isAdmin = false
): void {
  if (!isAdmin && recordCustomerId !== customerId) {
    throw new Error("Unauthorized");
  }
}

export type PaymentMode = "demo" | "square";

/**
 * Demo unless PAYMENT_MODE=square AND Square credentials are present.
 * Demo orders are recorded server-priced and are NEVER marked paid.
 */
export function resolvePaymentMode(
  env: NodeJS.ProcessEnv = process.env,
  ownerKillSwitch = false,
): PaymentMode {
  // Phase 4 kill switch: env or owner setting instantly forces demo.
  if (ownerKillSwitch || /^(1|true|on|yes)$/i.test((env.PAYMENTS_KILL_SWITCH ?? "").trim()))
    return "demo";
  if (env.PAYMENT_MODE !== "square") return "demo";
  if (!env.SQUARE_ACCESS_TOKEN || !env.SQUARE_LOCATION_ID) return "demo";
  return "square";
}

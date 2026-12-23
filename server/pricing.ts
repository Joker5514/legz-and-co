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

export interface CartQuoteItem {
  id: number;
  productId: number;
  variantId: number | null;
  quantity: number;
  priceAtTime: string | number;
}

export interface CartQuoteLine {
  cartItemId: number;
  productId: number;
  variantId: number | null;
  quantity: number;
  /** Product name from the catalog; null when the line couldn't be priced. */
  name: string | null;
  unitCents: number;
  lineCents: number;
}

export interface CartQuote {
  lines: CartQuoteLine[];
  /** Server totals (same computeTotals the order uses); null if any line can't be priced. */
  totals: OrderTotals | null;
  /** The only shipping/tax sentence the storefront shows. */
  shippingPolicy: string;
  /** Shopper-safe reason the cart can't be priced right now. */
  issue: string | null;
}

/**
 * Read-only cart quote for the cart/checkout UI. Uses the server-priced lines
 * (index-aligned with items) so the client never re-implements shipping, tax
 * or price policy. Without priced lines it falls back to the stored
 * priceAtTime for display and returns no totals.
 */
export function buildCartQuote(items: CartQuoteItem[], priced: PricedLine[] | null, issue: string | null = null): CartQuote {
  const shippingPolicy = shippingPolicyText();
  if (items.length === 0) return { lines: [], totals: null, shippingPolicy, issue: null };
  if (priced && priced.length !== items.length) throw new Error("Priced lines do not match cart items");
  const lines = items.map((it, i): CartQuoteLine => {
    const p = priced?.[i];
    const unitCents = p ? p.unitCents : toCents(it.priceAtTime);
    return {
      cartItemId: it.id,
      productId: it.productId,
      variantId: it.variantId ?? null,
      quantity: it.quantity,
      name: p ? p.name : null,
      unitCents,
      lineCents: unitCents * it.quantity,
    };
  });
  return { lines, totals: priced ? computeTotals(priced) : null, shippingPolicy, issue: priced ? null : issue ?? "Some items can't be priced right now." };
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
 * The complete Square configuration. Checkout without the webhook half can
 * take money that the app can never mark paid, so token+location alone is
 * NOT a usable Square setup.
 */
export const SQUARE_REQUIRED_ENV = [
  "SQUARE_ACCESS_TOKEN",
  "SQUARE_LOCATION_ID",
  "SQUARE_WEBHOOK_SIGNATURE_KEY",
  "SQUARE_WEBHOOK_NOTIFICATION_URL",
] as const;

function envPresent(env: NodeJS.ProcessEnv, name: string): boolean {
  return !!env[name]?.trim();
}

/**
 * Fail-closed Square env validation. An explicitly unconfigured demo mode
 * (PAYMENT_MODE unset/demo and every SQUARE_* value blank) is valid and
 * never charges. But PAYMENT_MODE=square, or ANY Square value present,
 * requires the complete required set — a half-configured Square must not
 * start and silently fall back. Problems name variables only, never values.
 */
export function validateSquareConfig(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  const mode = (env.PAYMENT_MODE ?? "").trim().toLowerCase();
  if (mode && mode !== "demo" && mode !== "square") {
    problems.push("PAYMENT_MODE must be demo or square");
  }

  // OAuth connect/import config (Lane D) is not payment config: Heather can
  // connect Square and import products before checkout credentials exist.
  const oauthConnectConfigured = !!env.SQUARE_OAUTH_CLIENT_ID?.trim();
  const anySquareConfig = Object.entries(env)
    .some(([name, value]) => name.startsWith("SQUARE_") &&
      !name.startsWith("SQUARE_OAUTH_") && name !== "SQUARE_TOKEN_ENCRYPTION_KEY" &&
      // SQUARE_ENVIRONMENT is shared: it only signals partial PAYMENT config
      // when OAuth connect is not the reason it is set.
      !(name === "SQUARE_ENVIRONMENT" && oauthConnectConfigured) &&
      !!value?.trim());
  if (mode === "square" || anySquareConfig) {
    const missing = SQUARE_REQUIRED_ENV.filter((name) => !envPresent(env, name));
    if (missing.length) {
      problems.push(
        "Square payments are partially configured; missing " + missing.join(", ") +
        ". Set the complete Square payment configuration or remove the Square payment values and use PAYMENT_MODE=demo."
      );
    }
  }

  const environment = (env.SQUARE_ENVIRONMENT ?? "").trim().toLowerCase();
  if (environment && environment !== "sandbox" && environment !== "production") {
    problems.push("SQUARE_ENVIRONMENT must be sandbox or production");
  }

  const notificationUrl = env.SQUARE_WEBHOOK_NOTIFICATION_URL?.trim();
  if (notificationUrl) {
    let valid = false;
    try {
      const url = new URL(notificationUrl);
      valid = url.protocol === "https:" &&
        url.pathname === "/api/webhooks/square" &&
        !/your[-_]?domain/i.test(url.hostname);
    } catch { valid = false; }
    if (!valid) {
      problems.push("SQUARE_WEBHOOK_NOTIFICATION_URL must be the exact https://<your-domain>/api/webhooks/square URL registered with Square");
    }
  }

  const redirectUrl = env.SQUARE_REDIRECT_URL?.trim();
  if (redirectUrl) {
    try { new URL(redirectUrl); }
    catch { problems.push("SQUARE_REDIRECT_URL must be a valid URL"); }
  }

  return problems;
}

/**
 * Demo unless PAYMENT_MODE=square AND the complete Square configuration is
 * present and valid. Demo orders are recorded server-priced and are NEVER
 * marked paid. Startup validation (validateSquareConfig) refuses to boot
 * half-configured; this resolver also fails closed if env changes at runtime.
 */
export function resolvePaymentMode(
  env: NodeJS.ProcessEnv = process.env,
  ownerKillSwitch = false,
): PaymentMode {
  // Phase 4 kill switch: env or owner setting instantly forces demo.
  if (ownerKillSwitch || /^(1|true|on|yes)$/i.test((env.PAYMENTS_KILL_SWITCH ?? "").trim()))
    return "demo";
  if ((env.PAYMENT_MODE ?? "").trim().toLowerCase() !== "square") return "demo";
  if (validateSquareConfig(env).length) return "demo";
  return "square";
}

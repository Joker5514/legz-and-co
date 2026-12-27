import { createHmac, timingSafeEqual } from "crypto";
import { validateSquareConfig } from "./pricing";

/**
 * Square integration (plain fetch, no SDK).
 * Docs: https://developer.squareup.com/docs/checkout-api/payment-links
 *       https://developer.squareup.com/docs/webhooks/step3validate
 *       https://developer.squareup.com/reference/square/refunds-api/create-refund
 */

export const SQUARE_VERSION = "2025-10-16";

export function squareBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  return (env.SQUARE_ENVIRONMENT ?? "").trim().toLowerCase() === "production"
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";
}

function squareHeaders(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const token = env.SQUARE_ACCESS_TOKEN?.trim();
  if (!token) throw new Error("SQUARE_ACCESS_TOKEN is not set");
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "Square-Version": SQUARE_VERSION,
  };
}

export interface SquareLineItem {
  name: string;
  quantity: number;
  unitCents: number;
}

/**
 * Create a hosted Square checkout (Payment Link) for a server-priced order.
 * reference_id carries our internal order id so the webhook can map back.
 * Idempotency key is derived from the order id (Square limit: 45 chars),
 * so retrying checkout for the same order returns the same link.
 */
export async function createSquarePaymentLink(opts: {
  orderId: number;
  lineItems: SquareLineItem[];
  shippingCents: number;
  taxCents: number;
  redirectUrl?: string;
  /** Rotates the idempotency key after a prior link was deactivated/expired,
   * so Square does not hand back the dead link for the same order. */
  idempotencySuffix?: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ paymentLinkId: string; checkoutUrl: string; squareOrderId?: string }> {
  const env = opts.env ?? process.env;
  // Fail closed: never create a checkout link from a half-configured Square
  // (e.g. token+location without the webhook half that marks orders paid).
  const problems = validateSquareConfig(env);
  if (problems.length) throw new Error(problems.join("; "));
  const fetchFn = opts.fetchFn ?? fetch;

  const line_items = opts.lineItems.map((li) => ({
    name: li.name.slice(0, 255),
    quantity: String(li.quantity),
    base_price_money: { amount: li.unitCents, currency: "USD" },
  }));
  // Shipping/tax as explicit line items so Square total == server total.
  if (opts.shippingCents > 0) {
    line_items.push({
      name: "Shipping",
      quantity: "1",
      base_price_money: { amount: opts.shippingCents, currency: "USD" },
    });
  }
  if (opts.taxCents > 0) {
    line_items.push({
      name: "Tax",
      quantity: "1",
      base_price_money: { amount: opts.taxCents, currency: "USD" },
    });
  }

  const res = await fetchFn(`${squareBaseUrl(env)}/v2/online-checkout/payment-links`, {
    method: "POST",
    headers: squareHeaders(env),
    body: JSON.stringify({
      idempotency_key: `legz-order-${opts.orderId}${opts.idempotencySuffix ? "-" + opts.idempotencySuffix.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 16) : ""}`.slice(0, 45),
      order: {
        location_id: env.SQUARE_LOCATION_ID,
        reference_id: String(opts.orderId),
        line_items,
      },
      checkout_options: opts.redirectUrl ? { redirect_url: opts.redirectUrl } : undefined,
    }),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data.payment_link?.url) {
    throw new Error(
      `Square payment link failed (${res.status}): ${JSON.stringify(data.errors ?? data).slice(0, 300)}`
    );
  }
  return {
    paymentLinkId: data.payment_link.id,
    checkoutUrl: data.payment_link.url,
    squareOrderId: data.payment_link.order_id,
  };
}

export interface SquarePaymentLinkState {
  paymentLinkId: string;
  squareOrderId: string | null;
  alreadyGone: boolean;
}

/** Read a payment link so callers can reconcile its Square order before DELETE. */
export async function getSquarePaymentLink(opts: {
  paymentLinkId: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<SquarePaymentLinkState> {
  const paymentLinkId = opts.paymentLinkId?.trim();
  if (!paymentLinkId) throw new Error("Square payment link id is not set");
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const res = await fetchFn(
    `${squareBaseUrl(env)}/v2/online-checkout/payment-links/${encodeURIComponent(paymentLinkId)}`,
    { method: "GET", headers: squareHeaders(env) }
  );
  if (res.status === 404) return { paymentLinkId, squareOrderId: null, alreadyGone: true };
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Square payment link lookup failed (${res.status}): ${JSON.stringify(data.errors ?? data).slice(0, 300)}`
    );
  }
  return {
    paymentLinkId,
    squareOrderId: typeof data.payment_link?.order_id === "string" ? data.payment_link.order_id : null,
    alreadyGone: false,
  };
}

export interface SquareOrderPaymentState {
  squareOrderId: string;
  state: string | null;
  tenders: { paymentId: string | null; amountCents: number | null; currency: string | null }[];
  totalCents: number | null;
  currency: string | null;
}

/** Read Square order payment state (state + tenders) before deleting its link. */
export async function getSquareOrderPaymentState(opts: {
  squareOrderId: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<SquareOrderPaymentState> {
  const squareOrderId = opts.squareOrderId?.trim();
  if (!squareOrderId) throw new Error("Square order id is not set");
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const res = await fetchFn(
    `${squareBaseUrl(env)}/v2/orders/${encodeURIComponent(squareOrderId)}`,
    { method: "GET", headers: squareHeaders(env) }
  );
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data.order) {
    throw new Error(
      `Square order lookup failed (${res.status}): ${JSON.stringify(data.errors ?? data).slice(0, 300)}`
    );
  }
  const order = data.order;
  return {
    squareOrderId,
    state: typeof order.state === "string" ? order.state : null,
    tenders: Array.isArray(order.tenders)
      ? order.tenders.map((t: any) => ({
          paymentId: typeof t?.payment_id === "string" ? t.payment_id : null,
          amountCents: typeof t?.amount_money?.amount === "number" ? t.amount_money.amount : null,
          currency: typeof t?.amount_money?.currency === "string" ? t.amount_money.currency : null,
        }))
      : [],
    totalCents: typeof order.total_money?.amount === "number" ? order.total_money.amount : null,
    currency: typeof order.total_money?.currency === "string" ? order.total_money.currency : null,
  };
}

/**
 * Deactivate a hosted Square checkout link so its URL cannot be reused for a
 * second payment after the order is paid or cancelled.
 * DELETE /v2/online-checkout/payment-links/{id}
 * Idempotent: a 404 means the link is already gone and counts as success.
 * Only the access token is required here — cleanup must still run even if
 * some other Square setting was later removed.
 */
export async function deleteSquarePaymentLink(opts: {
  paymentLinkId: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ paymentLinkId: string; alreadyGone: boolean }> {
  const paymentLinkId = opts.paymentLinkId?.trim();
  if (!paymentLinkId) throw new Error("Square payment link id is not set");
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const res = await fetchFn(
    `${squareBaseUrl(env)}/v2/online-checkout/payment-links/${encodeURIComponent(paymentLinkId)}`,
    { method: "DELETE", headers: squareHeaders(env) }
  );
  if (res.status === 404) return { paymentLinkId, alreadyGone: true };
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Square payment link deactivation failed (${res.status}): ${JSON.stringify(data.errors ?? data).slice(0, 300)}`
    );
  }
  return { paymentLinkId, alreadyGone: false };
}

/**
 * Thrown by createSquareRefund. definitive=true only when Square answered with
 * a 4xx rejection (the refund was certainly NOT created). Network errors,
 * timeouts, 408/429 and 5xx are ambiguous: Square may have accepted it.
 */
export class SquareRefundError extends Error {
  constructor(message: string, public readonly definitive: boolean, public readonly httpStatus?: number) {
    super(message);
    this.name = "SquareRefundError";
  }
}

/** Admin-only refund via Square Refunds API. Amount capped by caller. */
export async function createSquareRefund(opts: {
  squarePaymentId: string;
  amountCents: number;
  orderId: number;
  /** Unique per refund attempt (H1). Square limit: 45 chars. */
  idempotencyKey: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ refundId: string; status: string }> {
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(`${squareBaseUrl(env)}/v2/refunds`, {
    method: "POST",
    headers: squareHeaders(env),
    body: JSON.stringify({
      idempotency_key: opts.idempotencyKey.slice(0, 45),
      payment_id: opts.squarePaymentId,
      amount_money: { amount: opts.amountCents, currency: "USD" },
      reason: "Requested by customer",
    }),
    });
  } catch (err) {
    throw new SquareRefundError("Square refund request did not complete: " + String((err as Error)?.message ?? err).slice(0, 200), false);
  }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data.refund?.id) {
    // A 2xx without a refund id, 408, 429 and 5xx are ambiguous; only a 4xx rejection is definitive.
    const definitive = res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429;
    throw new SquareRefundError(
      "Square refund failed (" + res.status + "): " + JSON.stringify(data.errors ?? data).slice(0, 300),
      definitive,
      res.status
    );
  }
  return { refundId: data.refund.id, status: data.refund.status };
}

/**
 * Verify Square webhook signature:
 *   x-square-hmacsha256-signature == base64(HMAC-SHA256(signatureKey, notificationUrl + rawBody))
 * Constant-time compare. Returns false on any missing input.
 */
export function verifySquareSignature(opts: {
  rawBody: string;
  signature: string | undefined;
  signatureKey: string | undefined;
  notificationUrl: string | undefined;
}): boolean {
  const { rawBody, signature, signatureKey, notificationUrl } = opts;
  if (!signature || !signatureKey || !notificationUrl) return false;
  const expected = createHmac("sha256", signatureKey)
    .update(notificationUrl + rawBody)
    .digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

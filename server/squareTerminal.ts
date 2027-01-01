import { squareBaseUrl, SQUARE_VERSION } from "./square";
import { validateSquareConfig } from "./pricing";

/**
 * Square Terminal API + Payments API verification (plain fetch, no SDK).
 * Docs: https://developer.squareup.com/docs/terminal-api/overview
 *       https://developer.squareup.com/reference/square/terminal-api
 *       https://developer.squareup.com/reference/square/payments-api/get-payment
 *
 * Terminal flow: pair the $299 Terminal with a device code, then the server
 * creates a checkout for a paired device id; the customer taps/inserts on
 * the Terminal; `terminal.checkout.updated` webhooks report the outcome.
 * Sandbox uses simulator device ids and never takes real money.
 *
 * Every function takes an injected fetchFn/env for unit tests. The access
 * token stays server-side; nothing here is ever returned to a client.
 */

function headers(env: NodeJS.ProcessEnv): Record<string, string> {
  const token = env.SQUARE_ACCESS_TOKEN?.trim();
  if (!token) throw new Error("SQUARE_ACCESS_TOKEN is not set");
  return {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    "Square-Version": SQUARE_VERSION,
  };
}

async function squareFetch(
  path: string,
  init: { method: string; body?: unknown },
  env: NodeJS.ProcessEnv,
  fetchFn: typeof fetch,
): Promise<any> {
  const res = await fetchFn(`${squareBaseUrl(env)}${path}`, {
    method: init.method,
    headers: headers(env),
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Square ${init.method} ${path} failed (${res.status}): ${JSON.stringify(data.errors ?? data).slice(0, 300)}`,
    );
  }
  return data;
}

export interface TerminalCheckout {
  checkoutId: string;
  status: string; // PENDING | IN_PROGRESS | CANCEL_REQUESTED | CANCELED | COMPLETED
  deviceId: string | null;
  amountCents: number | null;
  currency: string | null;
  squareOrderId: string | null;
  paymentIds: string[];
  referenceId: string | null;
}

export function parseTerminalCheckout(raw: any): TerminalCheckout | null {
  const c = raw?.checkout ?? raw;
  if (!c?.id) return null;
  return {
    checkoutId: String(c.id),
    status: String(c.status ?? "PENDING"),
    deviceId: c.device_options?.device_id ?? null,
    amountCents: typeof c.amount_money?.amount === "number" ? c.amount_money.amount : null,
    currency: c.amount_money?.currency ?? null,
    squareOrderId: c.order_id ?? null,
    paymentIds: Array.isArray(c.payment_ids) ? c.payment_ids.map(String) : [],
    referenceId: c.reference_id ?? null,
  };
}

/** Create a Terminal checkout for a server-priced in-person sale. */
export async function createTerminalCheckout(opts: {
  orderId: number;
  amountCents: number;
  deviceId: string;
  note?: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<TerminalCheckout> {
  const env = opts.env ?? process.env;
  const problems = validateSquareConfig(env);
  if (problems.length) throw new Error(problems.join("; "));
  if (!Number.isInteger(opts.amountCents) || opts.amountCents <= 0) {
    throw new Error("Terminal checkout amount must be a positive whole number of cents");
  }
  const deviceId = opts.deviceId?.trim();
  if (!deviceId) throw new Error("No Square Terminal device is paired");
  const data = await squareFetch(
    "/v2/terminals/checkouts",
    {
      method: "POST",
      body: {
        idempotency_key: `legz-pos-${opts.orderId}`.slice(0, 45),
        checkout: {
          amount_money: { amount: opts.amountCents, currency: "USD" },
          device_options: { device_id: deviceId },
          reference_id: String(opts.orderId),
          note: (opts.note ?? `Legz and Co in-person sale #${opts.orderId}`).slice(0, 500),
          payment_options: { autocomplete: true },
        },
      },
    },
    env,
    opts.fetchFn ?? fetch,
  );
  const checkout = parseTerminalCheckout(data);
  if (!checkout) throw new Error("Square Terminal checkout returned no checkout id");
  return checkout;
}

export async function getTerminalCheckout(opts: {
  checkoutId: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<TerminalCheckout> {
  const env = opts.env ?? process.env;
  const data = await squareFetch(
    `/v2/terminals/checkouts/${encodeURIComponent(opts.checkoutId)}`,
    { method: "GET" },
    env,
    opts.fetchFn ?? fetch,
  );
  const checkout = parseTerminalCheckout(data);
  if (!checkout) throw new Error("Square Terminal checkout lookup returned no checkout");
  return checkout;
}

export async function cancelTerminalCheckout(opts: {
  checkoutId: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<TerminalCheckout> {
  const env = opts.env ?? process.env;
  const data = await squareFetch(
    `/v2/terminals/checkouts/${encodeURIComponent(opts.checkoutId)}/cancel`,
    { method: "POST", body: {} },
    env,
    opts.fetchFn ?? fetch,
  );
  const checkout = parseTerminalCheckout(data);
  if (!checkout) throw new Error("Square Terminal cancel returned no checkout");
  return checkout;
}

/** Device pairing code: enter it on the Terminal to pair it to the location. */
export async function createTerminalDeviceCode(opts: {
  name?: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ deviceCodeId: string; code: string; status: string; deviceId: string | null; pairBy: string | null }> {
  const env = opts.env ?? process.env;
  const problems = validateSquareConfig(env);
  if (problems.length) throw new Error(problems.join("; "));
  const data = await squareFetch(
    "/v2/devices/codes",
    {
      method: "POST",
      body: {
        idempotency_key: `legz-pair-${Date.now()}`.slice(0, 45),
        device_code: {
          name: (opts.name ?? "Legz and Co Terminal").slice(0, 100),
          product_type: "TERMINAL_API",
          location_id: env.SQUARE_LOCATION_ID,
        },
      },
    },
    env,
    opts.fetchFn ?? fetch,
  );
  const dc = data.device_code;
  if (!dc?.code) throw new Error("Square device code creation returned no code");
  return {
    deviceCodeId: String(dc.id ?? ""),
    code: String(dc.code),
    status: String(dc.status ?? "UNPAIRED"),
    deviceId: dc.device_id ?? null,
    pairBy: dc.pair_by ?? null,
  };
}

export async function listTerminalDevices(opts: {
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<{ deviceId: string; name: string | null; status: string | null; locationId: string | null }[]> {
  const env = opts.env ?? process.env;
  const data = await squareFetch("/v2/devices", { method: "GET" }, env, opts.fetchFn ?? fetch);
  const devices = Array.isArray(data.devices) ? data.devices : [];
  return devices
    .filter((d: any) => d?.id)
    .map((d: any) => ({
      deviceId: String(d.id),
      name: d.attributes?.name ?? d.name ?? null,
      status: d.status?.category ?? d.status ?? null,
      locationId: d.location_id ?? d.attributes?.location_id ?? null,
    }));
}

export interface SquarePaymentVerification {
  paymentId: string;
  status: string | null;
  amountCents: number | null;
  currency: string | null;
  locationId: string | null;
  squareOrderId: string | null;
  referenceId: string | null;
}

/**
 * Verify a payment the native Tap to Pay plugin claims to have taken.
 * The client-supplied payment id is untrusted until Square itself confirms
 * status + amount + location (caller compares against the server total).
 */
export async function getSquarePayment(opts: {
  paymentId: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<SquarePaymentVerification> {
  const env = opts.env ?? process.env;
  const data = await squareFetch(
    `/v2/payments/${encodeURIComponent(opts.paymentId)}`,
    { method: "GET" },
    env,
    opts.fetchFn ?? fetch,
  );
  const p = data.payment;
  if (!p?.id) throw new Error("Square payment lookup returned no payment");
  return {
    paymentId: String(p.id),
    status: p.status ?? null,
    amountCents: typeof p.amount_money?.amount === "number" ? p.amount_money.amount : null,
    currency: p.amount_money?.currency ?? null,
    locationId: p.location_id ?? null,
    squareOrderId: p.order_id ?? null,
    referenceId: p.reference_id ?? null,
  };
}

/** Pure check used by POS + webhook: exact amount, USD, completed. */
export function paymentMatchesSale(
  payment: { status: string | null; amountCents: number | null; currency: string | null },
  totalCents: number,
): { ok: boolean; reason?: string } {
  if (payment.status !== "COMPLETED") return { ok: false, reason: `payment status is ${payment.status ?? "unknown"}, not COMPLETED` };
  if (payment.currency !== "USD") return { ok: false, reason: `payment currency is ${payment.currency ?? "unknown"}, not USD` };
  if (payment.amountCents !== totalCents) {
    return { ok: false, reason: `payment amount ${payment.amountCents} does not match sale total ${totalCents}` };
  }
  return { ok: true };
}

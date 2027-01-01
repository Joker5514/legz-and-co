/**
 * In-person POS service (owner /owner/sell).
 *
 * The server prices every sale: catalog lines go through priceItems (DB
 * prices, variant rules), custom-amount lines are owner-entered amounts
 * validated here, tax comes from owner-confirmed store settings. The
 * client never submits a total.
 *
 * Money rules, same as online checkout:
 *  - Demo mode / payments paused: no Square charge is attempted, ever.
 *    The sale is recorded unpaid with an honest message (cash excepted:
 *    cash is the owner's own record that money changed hands).
 *  - Terminal / payment-link / tap sales only become "paid" from a
 *    verified Square signal (webhook, Terminal checkout read-back, or
 *    Payments API verification) with an exact amount match, forward-only.
 */
import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb, priceItems } from "./db";
import { auditLogs, orderItems, orders } from "../drizzle/schema";
import { formatCents, resolvePaymentMode, toCents } from "./pricing";
import { getCheckoutSettings, settingsSnapshotForOrder } from "./storefront";
import type { StoreSettings } from "./storeSettings";
import { addReceipt } from "./opsStore";
import { isPaymentsPaused } from "./payments";
import { applyTerminalCheckout, markPosOrderPaid } from "./posState";
export { applyTerminalCheckout, markPosOrderPaid } from "./posState";
import { createSquarePaymentLink } from "./square";
import {
  cancelTerminalCheckout,
  createTerminalCheckout,
  getSquarePayment,
  getTerminalCheckout,
  paymentMatchesSale,
} from "./squareTerminal";

export type PosMethod = "tap_to_pay" | "terminal" | "payment_link" | "cash";
export const POS_METHODS: PosMethod[] = ["tap_to_pay", "terminal", "payment_link", "cash"];

export interface PosLineInput {
  productId?: number;
  variantId?: number;
  customName?: string;
  customUnitCents?: number;
  quantity: number;
}

export interface PricedPosLine {
  productId: number | null;
  variantId: number | null;
  name: string;
  quantity: number;
  unitCents: number;
  totalCents: number;
  variantSnapshot: unknown;
}

export interface PosTotals {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  taxRateBps: number;
}

export const MAX_POS_LINES = 100;
export const MAX_CUSTOM_UNIT_CENTS = 1_000_000; // $10,000 per custom line unit

/** Validate + normalize custom-amount lines (pure, unit-tested). */
export function validateCustomLine(line: PosLineInput): PricedPosLine {
  const name = (line.customName ?? "").trim().slice(0, 255);
  if (!name) throw new TRPCError({ code: "BAD_REQUEST", message: "Custom item needs a name." });
  const unit = line.customUnitCents;
  if (!Number.isInteger(unit) || unit === undefined || unit <= 0 || unit > MAX_CUSTOM_UNIT_CENTS) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "Custom amount must be between $0.01 and $10,000.00.",
    });
  }
  if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 999) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Quantity must be a whole number between 1 and 999." });
  }
  return {
    productId: null,
    variantId: null,
    name,
    quantity: line.quantity,
    unitCents: unit,
    totalCents: unit * line.quantity,
    variantSnapshot: null,
  };
}

/**
 * In-person totals: no fulfillment fee; tax on the subtotal from
 * owner-confirmed settings. Unconfirmed tax rules block the sale plainly
 * (same fail-closed rule as online checkout) unless allowUnconfirmedTax
 * is set for a demo quote.
 */
export function computePosTotals(
  lines: PricedPosLine[],
  settings: Pick<StoreSettings, "storeRulesConfirmed" | "taxRateBps">,
  opts: { allowUnconfirmedTax?: boolean } = {},
): PosTotals {
  if (!lines.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Add at least one item to sell." });
  if (lines.length > MAX_POS_LINES) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `A sale can have at most ${MAX_POS_LINES} lines.` });
  }
  const taxConfirmed = settings.storeRulesConfirmed && settings.taxRateBps !== null;
  if (!taxConfirmed && !opts.allowUnconfirmedTax) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message:
        "In-person sales need the store rules confirmed first (tax rate). Confirm them in Store settings, then sell.",
    });
  }
  const subtotalCents = lines.reduce((s, l) => s + l.totalCents, 0);
  const taxRateBps = taxConfirmed ? (settings.taxRateBps as number) : 0;
  const taxCents = Math.round((subtotalCents * taxRateBps) / 10_000);
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents, taxRateBps };
}

export interface PosMethodStatus {
  method: PosMethod;
  available: boolean;
  reason?: string;
}

/** Honest per-method availability from server config (pure, unit-tested). */
export function posMethodStatuses(
  env: NodeJS.ProcessEnv,
  paymentsPaused: boolean,
): { mode: "demo" | "square"; methods: PosMethodStatus[]; terminalDeviceConfigured: boolean } {
  const mode = resolvePaymentMode(env, paymentsPaused);
  const terminalDeviceConfigured = !!(env.SQUARE_TERMINAL_DEVICE_ID ?? "").trim();
  const squareReason = paymentsPaused
    ? "Payments are paused right now. Cash can still be recorded."
    : mode !== "square"
      ? "Square is not connected for live payments yet (demo mode — no charge would be made)."
      : undefined;
  return {
    mode,
    terminalDeviceConfigured,
    methods: [
      {
        method: "tap_to_pay",
        available: !squareReason,
        reason: squareReason
          ? squareReason
          : "Needs the Legz app on a supported phone; the browser cannot tap.",
      },
      {
        method: "terminal",
        available: !squareReason && terminalDeviceConfigured,
        reason: squareReason ?? (terminalDeviceConfigured ? undefined : "No Square Terminal is paired yet."),
      },
      { method: "payment_link", available: !squareReason, reason: squareReason },
      { method: "cash", available: true },
    ],
  };
}

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

async function requireDb(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });
  return db;
}

async function audit(db: Db, userId: number, action: string, orderId: number, changes: unknown) {
  await db.insert(auditLogs).values({
    userId,
    action,
    entityType: "order",
    entityId: orderId,
    changes: changes as any,
  }).catch(() => {});
}

export async function pricePosLines(
  inputLines: PosLineInput[],
  settings: StoreSettings,
): Promise<PricedPosLine[]> {
  const catalog = inputLines.filter((l) => l.productId);
  const custom = inputLines.filter((l) => !l.productId);
  const pricedCatalog = catalog.length
    ? await priceItems(
        catalog.map((l) => ({ productId: l.productId!, variantId: l.variantId, quantity: l.quantity })),
        settings,
      )
    : [];
  return [
    ...pricedCatalog.map((l) => ({
      productId: l.productId,
      variantId: l.variantId ?? null,
      name: l.name,
      quantity: l.quantity,
      unitCents: l.unitCents,
      totalCents: l.totalCents,
      variantSnapshot: l.variantSnapshot ?? null,
    })),
    ...custom.map(validateCustomLine),
  ];
}

export interface CreateSaleResult {
  orderId: number;
  orderNumber: string;
  totalCents: number;
  subtotalCents: number;
  taxCents: number;
  mode: "demo" | "square";
  paymentsPaused: boolean;
  paymentStatus: string;
  message: string;
  checkoutUrl?: string | null;
  terminalCheckoutId?: string | null;
  terminalStatus?: string | null;
}

/**
 * Create the in-person sale order, then start the chosen collection.
 * Cash completes immediately (owner-recorded). Demo/paused Square methods
 * record the sale unpaid and say so — they never pretend to charge.
 */
export async function createPosSale(
  actor: { id: number; role: string },
  input: { lines: PosLineInput[]; method: PosMethod; walkInName?: string; contactEmail?: string },
  deps: { env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch } = {},
): Promise<CreateSaleResult> {
  const env = deps.env ?? process.env;
  const db = await requireDb();
  const settings = await getCheckoutSettings();
  const paused = await isPaymentsPaused();
  const { mode, methods } = posMethodStatuses(env, paused);
  const methodStatus = methods.find((m) => m.method === input.method)!;

  // Demo/paused Square methods still record the sale (honest unpaid), but a
  // method that can never run (no terminal paired in square mode) is refused
  // before creating an order the owner cannot collect on.
  if (input.method === "terminal" && mode === "square" && !methodStatus.available && !paused) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: methodStatus.reason });
  }

  const lines = await pricePosLines(input.lines, settings);
  const totals = computePosTotals(lines, settings, {
    // A demo sale is a record, not a charge; allow it before tax rules are
    // confirmed so the owner can rehearse. Real collection stays gated.
    allowUnconfirmedTax: mode === "demo" && input.method !== "cash",
  });
  if (totals.totalCents <= 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Sale total must be more than $0." });
  }

  const orderNumber = `POS-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const isCash = input.method === "cash";
  const orderId = await db.transaction(async (tx) => {
    const result: any = await tx.insert(orders).values({
      customerId: null, // walk-in
      orderNumber,
      status: isCash ? "confirmed" : "pending",
      subtotal: formatCents(totals.subtotalCents),
      shippingCost: "0.00",
      taxCost: formatCents(totals.taxCents),
      discountAmount: "0.00",
      total: formatCents(totals.totalCents),
      paymentProvider: isCash ? "cash" : mode === "square" ? "square" : "demo",
      paymentStatus: isCash ? "paid" : "unpaid",
      paidAt: isCash ? new Date() : null,
      contactEmail: input.contactEmail?.trim() || null,
      fulfillmentMethod: "pickup",
      fulfillmentDetails: { method: "pickup", channel: "in_person", posMethod: input.method },
      settingsSnapshot: settingsSnapshotForOrder(settings),
      channel: "in_person",
      posMethod: input.method,
      soldByUserId: actor.id,
      walkInName: input.walkInName?.trim().slice(0, 255) || null,
      notes: "In-person sale (owner POS)",
    });
    const id = Number(result?.[0]?.insertId ?? 0);
    if (!id) throw new Error("Sale creation failed");
    await tx.insert(orderItems).values(
      lines.map((l) => ({
        orderId: id,
        productId: l.productId,
        customName: l.productId ? null : l.name,
        variantId: l.variantId,
        quantity: l.quantity,
        variantSnapshot: l.variantSnapshot as any,
        pricePerUnit: formatCents(l.unitCents),
        totalPrice: formatCents(l.totalCents),
      })),
    );
    return id;
  });

  await audit(db, actor.id, "POS_SALE_CREATE", orderId, {
    method: input.method, totalCents: totals.totalCents, mode, paymentsPaused: paused,
  });

  const base: CreateSaleResult = {
    orderId,
    orderNumber,
    totalCents: totals.totalCents,
    subtotalCents: totals.subtotalCents,
    taxCents: totals.taxCents,
    mode,
    paymentsPaused: paused,
    paymentStatus: isCash ? "paid" : "unpaid",
    message: "",
  };

  if (isCash) {
    await addReceipt({
      kind: "pos_sale", channel: "in_person", target: String(orderId), status: "sent",
      actor: "owner", relatedType: "order", relatedId: orderId,
      detail: `Cash sale recorded (${totals.totalCents} cents)`,
    }).catch(() => {});
    return { ...base, message: "Cash sale recorded. No card was charged." };
  }

  if (mode === "demo") {
    await addReceipt({
      kind: "pos_sale", channel: "in_person", target: String(orderId),
      status: paused ? "held" : "not_connected", actor: "owner",
      relatedType: "order", relatedId: orderId,
      detail: paused ? "Payments paused — in-person sale recorded unpaid, no charge" : "Demo mode — in-person sale recorded unpaid, no charge",
    }).catch(() => {});
    return {
      ...base,
      message: paused
        ? "Payments are paused. The sale was recorded as unpaid — no charge was made."
        : "Demo mode: the sale was recorded as unpaid — no charge was made. Connect Square to take real in-person payments.",
    };
  }

  // Square mode, not paused: start real collection.
  if (input.method === "payment_link") {
    const link = await createSquarePaymentLink({
      orderId,
      lineItems: lines.map((l) => ({ name: l.name, quantity: l.quantity, unitCents: l.unitCents })),
      shippingCents: 0,
      taxCents: totals.taxCents,
      env,
      fetchFn: deps.fetchFn,
    });
    await db.update(orders).set({
      paymentStatus: "awaiting_payment",
      squarePaymentLinkId: link.paymentLinkId,
      squareOrderId: link.squareOrderId ?? null,
      squareCheckoutUrl: link.checkoutUrl,
      updatedAt: new Date(),
    }).where(eq(orders.id, orderId));
    await audit(db, actor.id, "POS_PAYMENT_LINK", orderId, { paymentLinkId: link.paymentLinkId });
    return {
      ...base, paymentStatus: "awaiting_payment", checkoutUrl: link.checkoutUrl,
      message: "Show the customer the QR/link to pay. This screen updates when Square confirms payment.",
    };
  }

  if (input.method === "terminal") {
    const deviceId = (env.SQUARE_TERMINAL_DEVICE_ID ?? "").trim();
    const checkout = await createTerminalCheckout({
      orderId, amountCents: totals.totalCents, deviceId, env, fetchFn: deps.fetchFn,
    });
    await db.update(orders).set({
      paymentStatus: "awaiting_payment",
      squareTerminalCheckoutId: checkout.checkoutId,
      squareTerminalDeviceId: checkout.deviceId ?? deviceId,
      squareTerminalStatus: checkout.status,
      squareOrderId: checkout.squareOrderId,
      updatedAt: new Date(),
    }).where(eq(orders.id, orderId));
    await audit(db, actor.id, "POS_TERMINAL_START", orderId, { checkoutId: checkout.checkoutId, deviceId });
    return {
      ...base, paymentStatus: "awaiting_payment",
      terminalCheckoutId: checkout.checkoutId, terminalStatus: checkout.status,
      message: "Sent to the Square Terminal. The customer can tap or insert their card there.",
    };
  }

  // tap_to_pay: order is priced + recorded; the native app collects, then
  // confirmTapPayment verifies with Square before anything is marked paid.
  await db.update(orders).set({ paymentStatus: "awaiting_payment", updatedAt: new Date() })
    .where(eq(orders.id, orderId));
  return {
    ...base, paymentStatus: "awaiting_payment",
    message: "Ready to tap. Hold the customer's card or phone near the top of this phone.",
  };
}

async function getPosOrder(db: Db, orderId: number) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Sale not found" });
  if (order.channel !== "in_person") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That order is not an in-person sale" });
  }
  return order;
}

/** Native tap finished: verify the claimed payment with Square, then mark paid. */
export async function confirmTapPayment(
  actor: { id: number },
  input: { orderId: number; paymentId: string },
  deps: { env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch } = {},
) {
  const env = deps.env ?? process.env;
  const db = await requireDb();
  const order = await getPosOrder(db, input.orderId);
  if (order.posMethod !== "tap_to_pay") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That sale was not started as Tap to Pay" });
  }
  if (await isPaymentsPaused()) {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Payments are paused; the tap was not verified or recorded as paid." });
  }
  if (resolvePaymentMode(env, false) !== "square") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Demo mode: no real tap payment can be verified. Nothing was marked paid." });
  }
  const payment = await getSquarePayment({ paymentId: input.paymentId, env, fetchFn: deps.fetchFn });
  const check = paymentMatchesSale(payment, toCents(order.total));
  if (!check.ok) {
    await audit(db, actor.id, "POS_TAP_VERIFY_FAILED", order.id, { paymentId: input.paymentId, reason: check.reason });
    throw new TRPCError({ code: "BAD_REQUEST", message: `Square payment did not verify: ${check.reason}. The sale was NOT marked paid.` });
  }
  const expectedLocation = (env.SQUARE_LOCATION_ID ?? "").trim();
  if (expectedLocation && payment.locationId && payment.locationId !== expectedLocation) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Square payment belongs to a different location. The sale was NOT marked paid." });
  }
  const outcome = await markPosOrderPaid(db, order, {
    paymentId: payment.paymentId,
    amountCents: payment.amountCents!,
    squareOrderId: payment.squareOrderId,
  });
  await audit(db, actor.id, "POS_TAP_CONFIRMED", order.id, { paymentId: payment.paymentId, outcome });
  return { orderId: order.id, outcome, paymentStatus: outcome === "marked_paid" || outcome === "already_paid" ? "paid" : order.paymentStatus };
}

/** Poll a sale; for Terminal sales also read Square back and reconcile. */
export async function posSaleStatus(
  orderId: number,
  deps: { env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch } = {},
) {
  const env = deps.env ?? process.env;
  const db = await requireDb();
  let order = await getPosOrder(db, orderId);
  if (
    order.posMethod === "terminal" &&
    order.squareTerminalCheckoutId &&
    order.paymentStatus !== "paid" &&
    resolvePaymentMode(env, await isPaymentsPaused()) === "square"
  ) {
    try {
      const checkout = await getTerminalCheckout({
        checkoutId: order.squareTerminalCheckoutId, env, fetchFn: deps.fetchFn,
      });
      await applyTerminalCheckout(db, order, checkout);
      order = await getPosOrder(db, orderId);
    } catch {
      /* status poll must not fail the screen; webhook is the other signal */
    }
  }
  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    paymentStatus: order.paymentStatus ?? "unpaid",
    posMethod: order.posMethod,
    totalCents: toCents(order.total),
    checkoutUrl: order.squareCheckoutUrl,
    terminalStatus: order.squareTerminalStatus,
    paidAt: order.paidAt,
  };
}

export async function cancelPosTerminal(
  actor: { id: number },
  orderId: number,
  deps: { env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch } = {},
) {
  const env = deps.env ?? process.env;
  const db = await requireDb();
  const order = await getPosOrder(db, orderId);
  if (!order.squareTerminalCheckoutId) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That sale has no Terminal checkout to cancel" });
  }
  if (order.paymentStatus === "paid") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That sale is already paid; refund it instead of cancelling." });
  }
  const checkout = await cancelTerminalCheckout({
    checkoutId: order.squareTerminalCheckoutId, env, fetchFn: deps.fetchFn,
  });
  const outcome = await applyTerminalCheckout(db, order, checkout);
  await audit(db, actor.id, "POS_TERMINAL_CANCEL", order.id, { checkoutId: checkout.checkoutId, outcome });
  return { orderId: order.id, outcome, terminalStatus: checkout.status };
}

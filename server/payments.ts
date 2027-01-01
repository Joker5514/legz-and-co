/**
 * Payment-side services shared by the Square webhook, checkout, refunds and
 * the owner's replay control. All order state changes go through the rules
 * in ./orderState so a late, duplicate or replayed event can never move an
 * order backwards (C1, C2, H1, H9).
 */
import { createHash, randomUUID } from "crypto";
import { and, asc, eq, gt, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { getDb } from "./db";
import { orderItems, orders, processedWebhookEvents, heldWebhookEvents, refunds } from "../drizzle/schema";
import { toCents } from "./pricing";
import { squareBaseUrl, SQUARE_VERSION, createSquareRefund, deleteSquarePaymentLink, getSquarePaymentLink, getSquareOrderPaymentState, SquareRefundError } from "./square";
import { getSettings, addReceipt, notifyOwner } from "./opsStore";
import { isStoreLiveForPayments } from "./ownerSimple";
import { paymentsKillSwitchEnv, type ReceiptInput } from "./phase4";
import { moneyGateBlocksCheckout } from "./moneyGates";
import { redactSecrets, safeError } from "./logRedact";
import { applyTerminalCheckout } from "./posState";
import { parseTerminalCheckout } from "./squareTerminal";
import {
  payablePaymentStatusPredicate,
  pendingStatusPredicate,
  canRecoverLatePayment,
  isPayablePaymentStatus,
  canMarkPaid,
  deriveRefundState,
  refundableRemainder,
  mapSquareRefundStatus,
  canUpdateRefundStatus,
} from "./orderState";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

/** H9: fail CLOSED. Any error reading settings is treated as "paused". */
export async function isPaymentsPaused(): Promise<boolean> {
  if (paymentsKillSwitchEnv()) return true;
  try {
    // Owner Simple Mode: draft/preview/paused stores must never silently
    // take live Square payments, even if the ops kill switch was lifted.
    if (!(await isStoreLiveForPayments())) return true;
    // Audit High 2: Square disconnect / env-vs-OAuth merchant mismatch
    // pauses env checkout even while the store is live.
    if (await moneyGateBlocksCheckout()) return true;
    const s = await getSettings();
    return !!s.paymentsKillSwitch;
  } catch (err) {
    console.error("[payments] settings unreadable - treating payments as PAUSED", safeError(err));
    return true;
  }
}

export function isDuplicateKeyError(err: unknown): boolean {
  let e: any = err;
  for (let i = 0; i < 4 && e; i++) {
    if (e.code === "ER_DUP_ENTRY" || e.errno === 1062) return true;
    e = e.cause;
  }
  return false;
}

export type SquareEventOutcome =
  | "duplicate"
  | "marked_paid"
  | "already_paid"
  | "ignored_state"
  | "amount_mismatch"
  | "order_not_found"
  | "refund_recorded"
  | "ignored";

export interface SquareEventDeps {
  db?: Db;
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
  notifyOwnerFn?: typeof notifyOwner;
  addReceiptFn?: (input: ReceiptInput) => Promise<unknown>;
}

export type SquareDeadLetterOutcome = "amount_mismatch" | "order_not_found";
export const SQUARE_DEAD_LETTER_STATUS = "dead_letter";

export function isSquareDeadLetterOutcome(outcome: SquareEventOutcome): outcome is SquareDeadLetterOutcome {
  return outcome === "amount_mismatch" || outcome === "order_not_found";
}

/** Stable dead-letter identity even if Square omitted event_id. */
export function squareDeadLetterEventId(event: any): string {
  const eventId = typeof event?.event_id === "string" ? event.event_id.trim() : "";
  if (eventId) return eventId.slice(0, 255);
  return "sha256:" + createHash("sha256").update(JSON.stringify(event ?? {})).digest("hex");
}

export interface SquareDeadLetterDetails {
  orderId?: number;
  squareOrderId?: string;
  squarePaymentId?: string;
  expectedCents?: number;
  receivedCents?: number;
  currency?: string;
}

export function buildSquareDeadLetter(event: any, outcome: SquareDeadLetterOutcome, details: SquareDeadLetterDetails) {
  return {
    provider: "square",
    eventId: squareDeadLetterEventId(event),
    eventType: String(event?.type ?? "unknown").slice(0, 100),
    payload: JSON.stringify(event ?? {}),
    status: SQUARE_DEAD_LETTER_STATUS,
    lastError: JSON.stringify({ reason: outcome, ...details }).slice(0, 1000),
  };
}

function deadLetterOutcomeFromRecord(lastError: string | null | undefined): SquareDeadLetterOutcome {
  try {
    const reason = JSON.parse(lastError ?? "{}")?.reason;
    if (reason === "amount_mismatch" || reason === "order_not_found") return reason;
  } catch { /* fall through */ }
  return "order_not_found";
}

export type PaymentLinkDeactivationReason = "paid" | "cancelled" | "owner_retry" | "superseded" | "expired" | "store_paused" | "product_archived" | "price_changed";
export interface PaymentLinkDeactivationResult {
  outcome: "skipped" | "deactivated" | "failed";
  orderId: number;
  paymentLinkId: string | null;
  alreadyGone?: boolean;
  reconciledPaymentId?: string;
  /** Square confirmed a completed payment, even if no tender payment_id was returned. */
  squarePaid?: boolean;
  error?: string;
}

/**
 * Deactivate an order's Square payment link after cancellation or when a
 * checkout restart supersedes it. Idempotent (Square 404 = already gone).
 * A failure never corrupts order state: it is structured-logged, receipted
 * as failed, and owner-notified for follow-up/retry.
 *
 * NEVER after successful payment: Square's DELETE payment-link sets the
 * associated Square order to CANCELED, so deleting a paid checkout's link
 * would cancel the Square-side order we just marked paid/confirmed. A
 * completed payment link cannot be paid again, so reason "paid" is a
 * deliberate no-op here (central guard for every caller).
 */
export async function deactivateSquarePaymentLinkForOrder(
  order: { id: number; squarePaymentLinkId?: string | null },
  reason: PaymentLinkDeactivationReason,
  deps: SquareEventDeps = {}
): Promise<PaymentLinkDeactivationResult> {
  const paymentLinkId = order.squarePaymentLinkId?.trim() || null;
  if (!paymentLinkId) return { outcome: "skipped", orderId: order.id, paymentLinkId: null };
  if (reason === "paid") return { outcome: "skipped", orderId: order.id, paymentLinkId };
  const receipt = deps.addReceiptFn ?? addReceipt;
  const notify = deps.notifyOwnerFn ?? notifyOwner;
  const reasonLabel = reason === "owner_retry" ? "settled (owner retry)"
    : reason === "superseded" ? "still open (checkout restarted with a new link)"
    : reason === "expired" ? "still unpaid past its payment-link expiry"
    : reason === "store_paused" ? "still open while sales/payments were paused"
    : reason === "product_archived" ? "still open for an archived product"
    : reason === "price_changed" ? "still open at a stale price" : reason;
  let phase: "reconcile" | "delete" = "reconcile";
  try {
    // Reconcile Square FIRST. Local state can lag a completed payment whose
    // webhook is delayed: deleting that link would cancel the paid Square
    // order, then late-payment recovery would mark us paid — inconsistent.
    // Unknown/unreachable Square state fails safe into the catch below
    // (failed receipt + owner alert, retryable) without a blind DELETE.
    const linkState = await getSquarePaymentLink({ paymentLinkId, env: deps.env, fetchFn: deps.fetchFn });
    if (!linkState.alreadyGone) {
      if (!linkState.squareOrderId) {
        throw new Error("Square payment link lookup returned no order id; payment state unknown, link not deleted");
      }
      const squareOrder = await getSquareOrderPaymentState({
        squareOrderId: linkState.squareOrderId, env: deps.env, fetchFn: deps.fetchFn,
      });
      const tender = squareOrder.tenders.find((t) => t.paymentId) ?? squareOrder.tenders[0];
      const squarePaid = squareOrder.state === "COMPLETED" || squareOrder.tenders.length > 0;
      if (squarePaid) {
        const paymentId = tender?.paymentId ?? undefined;
        if (deps.db && paymentId) {
          // Route through the same idempotent paid-marking / late-payment
          // recovery / dead-letter path as a webhook delivery.
          const outcome = await processSquareEvent(deps.db, {
            event_id: "reconcile:" + paymentId,
            type: "payment.updated",
            data: { object: { payment: {
              id: paymentId, status: "COMPLETED", order_id: linkState.squareOrderId,
              amount_money: {
                amount: tender?.amountCents ?? squareOrder.totalCents,
                currency: tender?.currency ?? squareOrder.currency ?? "USD",
              },
            } } },
          }, { ...deps, db: undefined });
          await receipt({ kind: "square_payment_link", channel: "square", target: String(order.id), status: "sent",
            providerId: paymentLinkId, actor: "system", relatedType: "order", relatedId: order.id,
            detail: "Square payment link NOT deleted: Square shows completed payment " + paymentId +
              " (reconciled outcome " + outcome + "); deleting would cancel the paid Square order" })
            .catch((err) => console.error(JSON.stringify({ event: "square_payment_link_receipt_failed", orderId: order.id, paymentLinkId, reason, error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) })));
          return { outcome: "skipped", orderId: order.id, paymentLinkId, reconciledPaymentId: paymentId, squarePaid: true };
        }
        await receipt({ kind: "square_payment_link", channel: "square", target: String(order.id), status: "failed",
          providerId: paymentLinkId, actor: "system", relatedType: "order", relatedId: order.id,
          detail: "Square payment link NOT deleted: Square shows a completed payment" +
            (paymentId ? " (" + paymentId + ")" : "") + " that could not be auto-reconciled; owner review required" })
          .catch((err) => console.error(JSON.stringify({ event: "square_payment_link_receipt_failed", orderId: order.id, paymentLinkId, reason, error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) })));
        await notify("payments", "Square shows order #" + order.id + " was paid — link not deleted",
          "Order #" + order.id + " is " + reasonLabel + " locally, but Square shows a completed payment" +
          (paymentId ? " (" + paymentId + ")" : "") + " for its checkout. The payment link was NOT deleted " +
          "(deleting would cancel the paid Square order). Review the order and fulfil or refund.",
          "order", order.id)
          .catch((err) => console.error(JSON.stringify({ event: "square_payment_link_notify_failed", orderId: order.id, paymentLinkId, reason, error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) })));
        return { outcome: "skipped", orderId: order.id, paymentLinkId, reconciledPaymentId: paymentId, squarePaid: true };
      }
      if (squareOrder.state !== "OPEN" && squareOrder.state !== "CANCELED") {
        throw new Error("Square order state " + (squareOrder.state ?? "unknown") +
          " is not confirmed unpaid; link not deleted");
      }
    }
    phase = "delete";
    const result = linkState.alreadyGone
      ? { paymentLinkId, alreadyGone: true }
      : await deleteSquarePaymentLink({ paymentLinkId, env: deps.env, fetchFn: deps.fetchFn });
    await receipt({ kind: "square_payment_link", channel: "square", target: String(order.id), status: "sent",
      providerId: paymentLinkId, actor: "system", relatedType: "order", relatedId: order.id,
      detail: "Square payment link deactivated after order " + reasonLabel + (result.alreadyGone ? " (already gone)" : "") })
      .catch((err) => console.error(JSON.stringify({ event: "square_payment_link_receipt_failed", orderId: order.id, paymentLinkId, reason, error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) })));
    return { outcome: "deactivated", orderId: order.id, paymentLinkId, alreadyGone: result.alreadyGone };
  } catch (err) {
    const error = redactSecrets(String((err as Error)?.message ?? err)).slice(0, 500);
    console.error(JSON.stringify({ event: "square_payment_link_deactivation_failed", orderId: order.id, paymentLinkId, reason, error }));
    await receipt({ kind: "square_payment_link", channel: "square", target: String(order.id), status: "failed",
      providerId: paymentLinkId, actor: "system", relatedType: "order", relatedId: order.id,
      detail: "Square payment link deactivation FAILED after order " + reasonLabel + ": " + error })
      .catch((receiptErr) => console.error(JSON.stringify({ event: "square_payment_link_receipt_failed", orderId: order.id, paymentLinkId, reason, error: redactSecrets(String((receiptErr as Error)?.message ?? receiptErr)).slice(0, 300) })));
    await notify("payments", "Square payment link still live for order #" + order.id,
      "Order #" + order.id + " is " + reasonLabel + ", but deactivating its Square payment link (" + paymentLinkId + ") failed: " + error +
      (phase === "reconcile"
        ? ". Square payment state could not be confirmed, so the link was NOT deleted. Do not delete it manually until the payment state is confirmed — retry from the owner tools or reconcile in Square first, because deleting a paid checkout cancels its Square order."
        : ". The link may still be reusable; deactivate it in Square or retry from the owner tools."),
      "order", order.id)
      .catch((notifyErr) => console.error(JSON.stringify({ event: "square_payment_link_notify_failed", orderId: order.id, paymentLinkId, reason, error: redactSecrets(String((notifyErr as Error)?.message ?? notifyErr)).slice(0, 300) })));
    return { outcome: "failed", orderId: order.id, paymentLinkId, error };
  }
}

/** Old-link recovery during checkout restart means the order is already paid:
 * the replacement checkout must be aborted, never handed out for a second payment. */
export function recoveredPaymentDuringCheckout(result: PaymentLinkDeactivationResult): boolean {
  return !!result.reconciledPaymentId || !!result.squarePaid;
}

/** Checkout restart must not hand out a replacement URL when the previous
 * link was paid/recovered OR its Square payment state could not be confirmed
 * (deactivation failed): either way the customer could pay twice. */
export function checkoutRestartMustAbort(result: PaymentLinkDeactivationResult): boolean {
  return recoveredPaymentDuringCheckout(result) || result.outcome === "failed";
}

export interface CheckoutLinkConflictOrder {
  id: number;
  status: string | null;
  paymentStatus: string | null;
  squarePaymentLinkId?: string | null;
  squareCheckoutUrl?: string | null;
}

export type CheckoutLinkConflictDecision =
  | { action: "reuse"; checkoutUrl: string }
  | { action: "conflict"; deactivateLink: boolean };

/**
 * Decide what a no-op conditional checkout update (affectedRows = 0) means.
 *
 * Square payment-link creation is idempotent per order, so two concurrent
 * checkout requests can receive the SAME link: the first stores it, the
 * second's conditional update matches no changed row. That second request
 * must return the shared checkout, never deactivate the stored link out
 * from under the first request.
 *
 * - Fresh order still pending/payable and already storing this link: reuse.
 * - Fresh order cancelled: conflict; deactivate the link so its URL
 *   cannot be reused. Fresh order paid/refunded: conflict WITHOUT
 *   deactivating (Square DELETE would cancel the paid Square order).
 * - Fresh order payable but storing a DIFFERENT link: our link was
 *   superseded; deactivate ours and conflict.
 * - Fresh order unreadable/missing: conflict WITHOUT deactivating, because
 *   the link may be the shared stored link of a concurrent request.
 */
export function resolveCheckoutLinkConflict(
  fresh: CheckoutLinkConflictOrder | null | undefined,
  link: { paymentLinkId: string; checkoutUrl: string }
): CheckoutLinkConflictDecision {
  if (!fresh) return { action: "conflict", deactivateLink: false };
  const payable = (fresh.status ?? "pending") === "pending" &&
    isPayablePaymentStatus(fresh.paymentStatus);
  if (payable && fresh.squarePaymentLinkId === link.paymentLinkId) {
    return { action: "reuse", checkoutUrl: fresh.squareCheckoutUrl || link.checkoutUrl };
  }
  const paidLike = ["paid", "partially_refunded", "refunded"].includes(fresh.paymentStatus ?? "");
  return { action: "conflict", deactivateLink: !paidLike };
}

/**
 * A no-op demo checkout update (affectedRows = 0) is success when the fresh
 * order is still pending/payable: MySQL reports zero changed rows when a
 * same-second retry writes identical values. Only a settled/changed order
 * is a real conflict.
 */
export function isDemoCheckoutNoOpSuccess(
  fresh: { status: string | null; paymentStatus: string | null } | null | undefined
): boolean {
  return !!fresh && (fresh.status ?? "pending") === "pending" &&
    isPayablePaymentStatus(fresh.paymentStatus);
}

/**
 * An owner-supplied retry paymentLinkId is trusted only when it is the
 * order's stored link or appears in this order's recorded link history
 * (checkout/deactivation receipts). Any other ID may belong to another
 * order; deleting it would cancel that order's Square checkout.
 */
export function isKnownOrderPaymentLink(input: {
  targetLinkId: string | null | undefined;
  currentLinkId: string | null | undefined;
  knownLinkIds: readonly (string | null | undefined)[];
}): boolean {
  const target = input.targetLinkId?.trim();
  if (!target) return false;
  if (target === input.currentLinkId?.trim()) return true;
  return input.knownLinkIds.some((id) => id?.trim() === target);
}

/**
 * Post-commit cancellation cleanup: deactivate the cancelled order's Square
 * payment link. The fresh re-read (for a link stored by a concurrent
 * checkout) is best-effort: if it fails, cleanup still runs against the
 * pre-transaction snapshot instead of escaping before deactivation/owner
 * notification. Returns the deactivation outcome; never throws, so the
 * committed cancellation response reports cleanup honestly.
 */
export async function runCancellationLinkCleanup(deps: {
  db?: Db;
  order: { id: number; squarePaymentLinkId?: string | null };
  readFresh: () => Promise<{ id: number; squarePaymentLinkId?: string | null;
    status?: string | null; paymentStatus?: string | null } | null | undefined>;
  deactivate?: typeof deactivateSquarePaymentLinkForOrder;
}): Promise<PaymentLinkDeactivationResult["outcome"]> {
  let target: { id: number; squarePaymentLinkId?: string | null } = deps.order;
  try {
    const fresh = await deps.readFresh();
    if (fresh) {
      // A completed-payment webhook may have recovered this cancelled order
      // to paid/confirmed while cleanup was starting. Deleting its link now
      // would cancel the just-paid Square order: skip cleanup entirely.
      if (["paid", "partially_refunded", "refunded"].includes(fresh.paymentStatus ?? "")) {
        return "skipped";
      }
      target = fresh;
    }
  } catch (err) {
    console.error(JSON.stringify({ event: "square_cancellation_fresh_read_failed", orderId: deps.order.id,
      error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) }));
  }
  try {
    return (await (deps.deactivate ?? deactivateSquarePaymentLinkForOrder)(target, "cancelled", { db: deps.db })).outcome;
  } catch (err) {
    console.error(JSON.stringify({ event: "square_cancellation_deactivation_failed", orderId: deps.order.id,
      error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) }));
    return "failed";
  }
}

/**
 * Resolve our order for a Square order id. Returns null only when the order is
 * confirmed missing (Square 404, no reference_id, or no matching row). A
 * transient lookup failure THROWS so the webhook answers non-2xx, nothing is
 * recorded as processed, and Square retries the delivery.
 */
async function findInternalOrder(db: Db, squareOrderId: string, deps: SquareEventDeps = {}) {
  const bySquareId = await db.select().from(orders).where(eq(orders.squareOrderId, squareOrderId)).limit(1);
  if (bySquareId[0]) return bySquareId[0];
  const env = deps.env ?? process.env;
  const token = env.SQUARE_ACCESS_TOKEN;
  if (!token) return null;
  const fetchFn = deps.fetchFn ?? fetch;
  let res: Response;
  try {
    res = await fetchFn(squareBaseUrl(env) + "/v2/orders/" + encodeURIComponent(squareOrderId), {
      headers: { Authorization: "Bearer " + token, "Square-Version": SQUARE_VERSION },
    });
  } catch (err) {
    throw new Error("Square order lookup failed (network); will retry: " + String((err as Error)?.message ?? err).slice(0, 200));
  }
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Square order lookup failed (" + res.status + "); will retry");
  const data: any = await res.json().catch(() => ({}));
  const ref = data.order?.reference_id;
  const internalId = ref ? parseInt(ref, 10) : NaN;
  if (!Number.isInteger(internalId)) return null;
  const rows = await db.select().from(orders).where(eq(orders.id, internalId)).limit(1);
  return rows[0] ?? null;
}

interface ProcessSquareEventResult {
  outcome: SquareEventOutcome;
  deadLetter?: { eventId: string; created: boolean; details: SquareDeadLetterDetails };
  deactivateLink?: { orderId: number; squarePaymentLinkId: string | null };
  latePaymentRecovered?: { orderId: number; paymentId: string };
  ignoredPayment?: { order: { id: number; status: string | null; paymentStatus: string | null; squarePaymentId: string | null }; paymentId: string };
}

/**
 * Apply one verified Square event exactly once. Reconciled outcomes insert
 * the processedWebhookEvents row inside the same transaction as the order
 * update, so a crash rolls both back and Square's retry is processed
 * cleanly, while a duplicate delivery is a no-op.
 *
 * amount_mismatch / order_not_found are NOT reconciled: no processed row is
 * written. The full event is persisted as a dead-letter in
 * heldWebhookEvents (status=dead_letter, owner-visible via heldEvents) for
 * idempotent replay/reconciliation, and the owner is notified.
 *
 * Payment-link deactivation and owner notifications run AFTER the
 * transaction commits, so a network failure can never roll back or corrupt
 * the paid order state.
 */
export async function processSquareEvent(db: Db, event: any, deps: SquareEventDeps = {}): Promise<SquareEventOutcome> {
  const eventId: string | undefined = typeof event?.event_id === "string" && event.event_id.trim() ? event.event_id.trim() : undefined;
  const type: string = event?.type ?? "";
  const payment = event?.data?.object?.payment;
  const refund = event?.data?.object?.refund;
  if (eventId) {
    const seen = await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, eventId)).limit(1);
    if (seen.length) {
      // A redelivery is also a deactivation retry: if the first delivery
      // marked the order paid but link deactivation failed, try again here
      // instead of leaving a reusable link behind a duplicate ack.
      if ((type === "payment.created" || type === "payment.updated") && payment?.status === "COMPLETED" && payment?.order_id) {
        try {
          const existing = await findInternalOrder(db, payment.order_id, deps);
          if (existing && (existing.status === "cancelled" ||
              ["paid", "partially_refunded", "refunded"].includes(existing.paymentStatus ?? ""))) {
            await deactivateSquarePaymentLinkForOrder(existing, existing.status === "cancelled" ? "cancelled" : "paid", { ...deps, db });
          }
        } catch (err) {
          console.error(JSON.stringify({ event: "square_duplicate_deactivation_retry_failed", eventId,
            error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) }));
        }
      }
      return "duplicate";
    }
  }

  // Resolve the order outside the transaction (may call Square's API).
  let target: { id: number } | null = null;
  if ((type === "payment.created" || type === "payment.updated") && payment?.order_id) {
    target = await findInternalOrder(db, payment.order_id, deps);
  }

  let result: ProcessSquareEventResult;
  try {
    result = await db.transaction(async (tx) => {
      const finalize = async (r: ProcessSquareEventResult): Promise<ProcessSquareEventResult> => {
        if (isSquareDeadLetterOutcome(r.outcome)) {
          const record = buildSquareDeadLetter(event, r.outcome, r.deadLetter?.details ?? {});
          const [existing] = await tx.select().from(heldWebhookEvents)
            .where(eq(heldWebhookEvents.eventId, record.eventId)).limit(1);
          if (existing) {
            const created = existing.status !== SQUARE_DEAD_LETTER_STATUS;
            await tx.update(heldWebhookEvents)
              .set({ eventType: record.eventType, payload: record.payload, status: SQUARE_DEAD_LETTER_STATUS,
                lastError: record.lastError, replayedAt: null, updatedAt: new Date() })
              .where(eq(heldWebhookEvents.id, existing.id));
            return { ...r, deadLetter: { eventId: record.eventId, created, details: r.deadLetter?.details ?? {} } };
          }
          await tx.insert(heldWebhookEvents).values(record);
          return { ...r, deadLetter: { eventId: record.eventId, created: true, details: r.deadLetter?.details ?? {} } };
        }
        if (eventId) await tx.insert(processedWebhookEvents).values({ provider: "square", eventId });
        // A previously held/failed/dead-lettered copy of this event is now
        // reconciled; close it so it never replays as if still outstanding.
        const heldId = eventId ?? squareDeadLetterEventId(event);
        const [held] = await tx.select().from(heldWebhookEvents)
          .where(eq(heldWebhookEvents.eventId, heldId)).limit(1);
        if (held && held.status !== "replayed") {
          await tx.update(heldWebhookEvents)
            .set({ status: "replayed", replayedAt: new Date(), lastError: null, updatedAt: new Date() })
            .where(eq(heldWebhookEvents.id, held.id));
        }
        return r;
      };

      if (type === "terminal.checkout.updated" || type === "terminal.checkout.created") {
        // Square Terminal (in-person POS): amount-verified, forward-only.
        // COMPLETED marks the sale paid; CANCELED returns it to unpaid;
        // anything else just records the terminal status. A completed
        // checkout for an unknown/mismatched sale dead-letters like a
        // payment mismatch — money may have been taken.
        const checkout = parseTerminalCheckout(event?.data?.object);
        if (!checkout) return finalize({ outcome: "ignored" });
        const [order] = await tx.select().from(orders)
          .where(eq(orders.squareTerminalCheckoutId, checkout.checkoutId)).limit(1).for("update");
        if (!order) {
          if (checkout.status.toUpperCase() === "COMPLETED") {
            return finalize({ outcome: "order_not_found", deadLetter: { eventId: "", created: false,
              details: { squareOrderId: checkout.squareOrderId ?? undefined,
                receivedCents: checkout.amountCents ?? undefined, currency: checkout.currency ?? undefined } } });
          }
          return finalize({ outcome: "ignored" });
        }
        const outcome = await applyTerminalCheckout(tx as unknown as Db, order, checkout);
        if (outcome === "amount_mismatch") {
          return finalize({ outcome: "amount_mismatch", deadLetter: { eventId: "", created: false,
            details: { orderId: order.id, squareOrderId: checkout.squareOrderId ?? undefined,
              expectedCents: toCents(order.total), receivedCents: checkout.amountCents ?? undefined,
              currency: checkout.currency ?? undefined } } });
        }
        return finalize({ outcome: outcome === "marked_paid" ? "marked_paid"
          : outcome === "already_paid" ? "already_paid" : "ignored" });
      }

      if (type === "payment.created" || type === "payment.updated") {
        if (payment?.status !== "COMPLETED" || !payment.order_id) return finalize({ outcome: "ignored" });
        const baseDetails: SquareDeadLetterDetails = {
          squareOrderId: payment.order_id,
          squarePaymentId: payment.id,
          receivedCents: typeof payment.amount_money?.amount === "number" ? payment.amount_money.amount : undefined,
          currency: payment.amount_money?.currency,
        };
        if (!target) return finalize({ outcome: "order_not_found", deadLetter: { eventId: "", created: false, details: baseDetails } });
        const [order] = await tx.select().from(orders).where(eq(orders.id, target.id)).for("update");
        if (!order) return finalize({ outcome: "order_not_found", deadLetter: { eventId: "", created: false, details: { ...baseDetails, orderId: target.id } } });
        if (order.squarePaymentId && order.squarePaymentId === payment.id && order.paymentStatus !== "unpaid" && order.paymentStatus !== "awaiting_payment")
          return finalize({ outcome: "already_paid", deactivateLink: { orderId: order.id, squarePaymentLinkId: order.squarePaymentLinkId } });
        const recoverLate = canRecoverLatePayment(order);
        if (!canMarkPaid(order) && !recoverLate) {
          return finalize({ outcome: "ignored_state", ignoredPayment: { order, paymentId: payment.id } });
        }
        const amount = payment.amount_money?.amount;
        const currency = payment.amount_money?.currency;
        if (currency !== "USD" || amount !== toCents(order.total)) {
          return finalize({ outcome: "amount_mismatch", deadLetter: { eventId: "", created: false,
            details: { ...baseDetails, orderId: order.id, expectedCents: toCents(order.total) } } });
        }
        if (recoverLate) {
          // Payment completed at Square before a delayed webhook, but the
          // owner already cancelled the awaiting-payment order. Money was
          // taken: recover as paid/confirmed and alert the owner to fulfil
          // or refund, instead of leaving a charge on a cancelled order.
          const res: any = await tx
            .update(orders)
            .set({ status: "confirmed", paymentProvider: "square", paymentStatus: "paid", squarePaymentId: payment.id,
              squareOrderId: payment.order_id, paidAt: new Date(), updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), eq(orders.status, "cancelled"),
              payablePaymentStatusPredicate(orders.paymentStatus)));
          if (Number(res?.[0]?.affectedRows ?? res?.affectedRows ?? 0) === 0) {
            return finalize({ outcome: "ignored_state", ignoredPayment: { order, paymentId: payment.id } });
          }
          return finalize({ outcome: "marked_paid",
            latePaymentRecovered: { orderId: order.id, paymentId: payment.id } });
        }
        // C2: conditional, forward-only update. A late/duplicate payment.updated
        // for a shipped, refunded or cancelled order changes nothing.
        const res: any = await tx
          .update(orders)
          .set({ status: "confirmed", paymentProvider: "square", paymentStatus: "paid", squarePaymentId: payment.id,
            squareOrderId: payment.order_id, paidAt: new Date(), updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), pendingStatusPredicate(orders.status), payablePaymentStatusPredicate(orders.paymentStatus)));
        const affected = Number(res?.[0]?.affectedRows ?? res?.affectedRows ?? 0);
        if (affected === 0) {
          // Row is locked FOR UPDATE, so this only happens if canMarkPaid and the SQL guard ever disagree.
          return finalize({ outcome: "ignored_state", ignoredPayment: { order, paymentId: payment.id } });
        }
        return finalize({ outcome: "marked_paid", deactivateLink: { orderId: order.id, squarePaymentLinkId: order.squarePaymentLinkId } });
      }

      if (type.startsWith("dispute.")) {
        // Chargeback/dispute: never mutate order money state from the
        // event alone; dead-letter it owner-visible for manual handling
        // in Square (evidence deadlines are Square-side).
        return finalize({ outcome: "amount_mismatch", deadLetter: { eventId: "", created: false,
          details: { squareOrderId: event?.data?.object?.dispute?.payment_id ?? undefined } } });
      }
      if ((type === "refund.created" || type === "refund.updated") && refund?.id) {
        await applyRefundUpdate(tx as unknown as Db, refund);
        return finalize({ outcome: "refund_recorded" });
      }
      return finalize({ outcome: "ignored" });
    });
  } catch (err) {
    // Only an already-recorded event id is a duplicate. Any other unique-key
    // conflict (e.g. two refund events racing on squareRefundId) rolls back
    // and is rethrown so the webhook answers 500 and Square redelivers.
    if (isDuplicateKeyError(err)) {
      if (eventId) {
        const seen = await db.select().from(processedWebhookEvents).where(eq(processedWebhookEvents.eventId, eventId)).limit(1);
        if (seen.length) return "duplicate";
      }
      const deadId = squareDeadLetterEventId(event);
      const [dead] = await db.select().from(heldWebhookEvents)
        .where(and(eq(heldWebhookEvents.eventId, deadId), eq(heldWebhookEvents.status, SQUARE_DEAD_LETTER_STATUS))).limit(1);
      if (dead) return deadLetterOutcomeFromRecord(dead.lastError);
    }
    throw err;
  }

  // Post-commit side effects: alerting + payment-link deactivation. None of
  // these may change the committed order outcome.
  if (result.deadLetter && isSquareDeadLetterOutcome(result.outcome)) {
    const details = result.deadLetter.details;
    console.error(JSON.stringify({ event: "square_webhook_dead_letter", outcome: result.outcome,
      eventId: result.deadLetter.eventId, created: result.deadLetter.created, ...details }));
    if (result.deadLetter.created) {
      const notify = deps.notifyOwnerFn ?? notifyOwner;
      const receipt = deps.addReceiptFn ?? addReceipt;
      await receipt({ kind: "square_webhook", channel: "square", status: "failed", providerId: result.deadLetter.eventId,
        actor: "system", relatedType: details.orderId ? "order" : undefined, relatedId: details.orderId,
        detail: type + " " + result.outcome + " - dead-letter stored for owner reconciliation (not marked processed)" })
        .catch((err) => console.error(JSON.stringify({ event: "square_dead_letter_receipt_failed", eventId: result.deadLetter!.eventId, error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) })));
      await notify("payments",
        result.outcome === "amount_mismatch"
          ? "Square payment amount mismatch" + (details.orderId ? " for order #" + details.orderId : "")
          : "Square payment for unknown order",
        result.outcome === "amount_mismatch"
          ? "Square reported " + details.receivedCents + " " + (details.currency ?? "") + " but order #" + details.orderId +
            " totals " + details.expectedCents + " USD cents. The order was NOT marked paid. The event is stored as a dead-letter; fix the cause, then replay held events to reconcile."
          : "Square reported a completed payment (" + (details.squarePaymentId ?? "unknown") + ") for Square order " +
            (details.squareOrderId ?? "unknown") + ", which matches no order here. It was NOT applied. The event is stored as a dead-letter; fix the cause, then replay held events to reconcile.",
        details.orderId ? "order" : "webhook", details.orderId)
        .catch((err) => console.error(JSON.stringify({ event: "square_dead_letter_notify_failed", eventId: result.deadLetter!.eventId, error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) })));
    }
  }
  if (result.latePaymentRecovered) {
    const notify = deps.notifyOwnerFn ?? notifyOwner;
    await notify("payments",
      "Late Square payment recovered for cancelled order #" + result.latePaymentRecovered.orderId,
      "Square payment " + result.latePaymentRecovered.paymentId + " completed before its webhook arrived, " +
      "but order #" + result.latePaymentRecovered.orderId + " had already been cancelled. The order is now " +
      "marked paid/confirmed so the charge is recorded; fulfil it or refund the customer.",
      "order", result.latePaymentRecovered.orderId)
      .catch((err) => console.error(JSON.stringify({ event: "square_late_payment_notify_failed",
        orderId: result.latePaymentRecovered!.orderId,
        error: redactSecrets(String((err as Error)?.message ?? err)).slice(0, 300) })));
  }
  if (result.ignoredPayment) {
    await notifyIgnoredPayment(result.ignoredPayment.order, result.ignoredPayment.paymentId, deps);
  }
  if (result.deactivateLink) {
    await deactivateSquarePaymentLinkForOrder(
      { id: result.deactivateLink.orderId, squarePaymentLinkId: result.deactivateLink.squarePaymentLinkId },
      "paid",
      deps
    );
  }
  return result.outcome;
}

/**
 * A completed payment that will not be applied: the order is cancelled,
 * refunded, already paid by a different payment, or otherwise not payable.
 * Money may have been taken twice, so the owner is always told.
 */
async function notifyIgnoredPayment(order: { id: number; status: string | null; paymentStatus: string | null; squarePaymentId: string | null }, paymentId: string, deps: SquareEventDeps = {}) {
  const second = !!order.squarePaymentId && order.squarePaymentId !== paymentId;
  const why = second ? "already paid by payment " + order.squarePaymentId : "is " + order.status + " / " + order.paymentStatus;
  const notify = deps.notifyOwnerFn ?? notifyOwner;
  await notify("payments", "Unapplied Square payment for order #" + order.id,
    "Square reported a completed payment (" + paymentId + ") for an order that " + why + ". It was NOT applied. Review and refund in Square if needed.",
    "order", order.id).catch(() => {});
}

/** Upsert a refund row from Square's refund object and re-derive the order state. */
export function isValidSquareRefund(refund: any): boolean {
  const amount = refund?.amount_money?.amount;
  const currency = refund?.amount_money?.currency ?? "USD";
  return Boolean(refund?.id) && Number.isInteger(amount) && amount > 0 && currency === "USD";
}

export async function applyRefundUpdate(db: Db, refund: any) {
  if (!isValidSquareRefund(refund)) return;
  const next = mapSquareRefundStatus(refund.status);
  let [row] = await db.select().from(refunds).where(eq(refunds.squareRefundId, refund.id)).limit(1);
  let orderId: number | undefined = row?.orderId;
  if (!row) {
    if (!refund.payment_id) return;
    const [order] = await db.select().from(orders).where(eq(orders.squarePaymentId, refund.payment_id)).limit(1);
    if (!order) return;
    orderId = order.id;
    // The webhook can beat requestRefund's own write-back: attach it to the
    // owner's reserved attempt (same order + amount, no Square id yet)
    // instead of inserting a second row that double-reserves the cents.
    const amountCents = Number(refund.amount_money?.amount ?? 0);
    const [reservedRow] = await db.select().from(refunds)
      .where(and(eq(refunds.orderId, order.id), eq(refunds.status, "pending"), isNull(refunds.squareRefundId), eq(refunds.amountCents, amountCents)))
      .orderBy(asc(refunds.id)).limit(1);
    if (reservedRow) {
      await db.update(refunds).set({ squareRefundId: refund.id, ...(next !== "pending" ? { status: next } : {}), updatedAt: new Date() })
        .where(eq(refunds.id, reservedRow.id));
      await recomputeOrderRefundState(db, order.id);
      return;
    }
    // Refund issued outside the app (e.g. Square dashboard): record it.
    await db.insert(refunds).values({
      orderId: order.id,
      idempotencyKey: ("sq-" + refund.id).slice(0, 45),
      squareRefundId: refund.id,
      amountCents: Number(refund.amount_money?.amount ?? 0),
      status: next,
      actor: "square",
    });
  } else if (canUpdateRefundStatus(row.status, next)) {
    await db.update(refunds).set({ status: next, updatedAt: new Date() }).where(eq(refunds.id, row.id));
  }
  if (orderId) await recomputeOrderRefundState(db, orderId);
}

export async function recomputeOrderRefundState(db: Db, orderId: number) {
  const [order] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!order) return;
  if (!["paid", "partially_refunded", "refunded"].includes(order.paymentStatus ?? "")) return;
  const [agg] = await db
    .select({ cents: sql<string>`coalesce(sum(${refunds.amountCents}), 0)` })
    .from(refunds)
    .where(and(eq(refunds.orderId, orderId), eq(refunds.status, "completed")));
  const next = deriveRefundState({ status: order.status, paymentStatus: order.paymentStatus, totalCents: toCents(order.total) }, Number(agg?.cents ?? 0));
  await db.update(orders).set({ status: next.status as any, paymentStatus: next.paymentStatus, refundedCents: next.refundedCents, updatedAt: new Date() })
    .where(eq(orders.id, orderId));
}


// ---------------------------------------------------------------------------
// Audit High 3: outstanding payment links must not outlive pause/kill/
// archive/price-change, and must expire. Square payment links have no
// native expiry, so expiry is app-side: sweep + DeletePaymentLink (via the
// reconcile-first deactivation above, never a blind DELETE).
// ---------------------------------------------------------------------------

export const DEFAULT_PAYMENT_LINK_TTL_HOURS = 72;

export function paymentLinkTtlHours(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number((env.SQUARE_PAYMENT_LINK_TTL_HOURS ?? "").trim());
  if (!Number.isFinite(raw) || raw <= 0) return DEFAULT_PAYMENT_LINK_TTL_HOURS;
  return Math.max(1, Math.min(720, Math.floor(raw)));
}

export interface OutstandingLinkOrder {
  id: number;
  status: string | null;
  paymentStatus: string | null;
  squarePaymentLinkId?: string | null;
  squareCheckoutUrl?: string | null;
  updatedAt?: Date | string | null;
}

/** A link is outstanding only on a pending, still-payable order with a URL handed out. */
export function isOutstandingPaymentLinkOrder(
  order: OutstandingLinkOrder,
  opts: { staleBefore?: Date } = {},
): boolean {
  if (!order.squarePaymentLinkId?.trim() || !order.squareCheckoutUrl?.trim()) return false;
  if ((order.status ?? "pending") !== "pending") return false;
  if (!isPayablePaymentStatus(order.paymentStatus)) return false;
  if (opts.staleBefore) {
    const updated = order.updatedAt ? new Date(order.updatedAt).getTime() : NaN;
    if (!Number.isFinite(updated) || updated >= opts.staleBefore.getTime()) return false;
  }
  return true;
}

export interface OutstandingLinkSweepResult {
  attempted: number;
  deactivated: number;
  skipped: number;
  failed: number;
}

/**
 * Deactivate outstanding links (bounded). Scope by product/variant (archive
 * or price change), by age (expiry), or unscoped (pause/kill switch).
 * The link id is kept as a tombstone and only the URL is cleared, so a
 * later checkout restart rotates its Square idempotency key instead of
 * resurrecting the deleted link. Never throws: failures are receipted and
 * owner-notified by the deactivation service and counted here.
 */
export async function deactivateOutstandingPaymentLinks(opts: {
  reason: Exclude<PaymentLinkDeactivationReason, "paid">;
  productId?: number;
  variantId?: number;
  staleBefore?: Date;
  limit?: number;
  db?: Db;
  fetchFn?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}): Promise<OutstandingLinkSweepResult> {
  const result: OutstandingLinkSweepResult = { attempted: 0, deactivated: 0, skipped: 0, failed: 0 };
  const db = opts.db ?? (await getDb().catch(() => null));
  if (!db) return result;
  const limit = Math.max(1, Math.min(500, Math.floor(opts.limit ?? 200) || 200));
  let rows: any[];
  try {
    if (opts.productId || opts.variantId) {
      const itemRows = await db.select({ orderId: orderItems.orderId }).from(orderItems)
        .where(opts.variantId ? eq(orderItems.variantId, opts.variantId) : eq(orderItems.productId, opts.productId!));
      const orderIds = Array.from(new Set(itemRows.map((r: any) => r.orderId))).slice(0, limit);
      if (!orderIds.length) return result;
      rows = await db.select().from(orders).where(inArray(orders.id, orderIds)).limit(limit);
    } else {
      rows = await db.select().from(orders)
        .where(and(pendingStatusPredicate(orders.status), payablePaymentStatusPredicate(orders.paymentStatus), isNotNull(orders.squarePaymentLinkId), isNotNull(orders.squareCheckoutUrl)))
        .orderBy(asc(orders.id)).limit(limit);
    }
  } catch (err) {
    console.error(JSON.stringify({ event: "square_link_sweep_read_failed", reason: opts.reason,
      error: String((err as Error)?.message ?? err).slice(0, 300) }));
    return result;
  }
  for (const order of rows) {
    if (!isOutstandingPaymentLinkOrder(order, { staleBefore: opts.staleBefore })) continue;
    result.attempted++;
    const outcome = await deactivateSquarePaymentLinkForOrder(
      { id: order.id, squarePaymentLinkId: order.squarePaymentLinkId },
      opts.reason,
      { db, fetchFn: opts.fetchFn, env: opts.env },
    ).catch(() => ({ outcome: "failed" as const }));
    if (outcome.outcome === "deactivated") {
      result.deactivated++;
      await db.update(orders)
        .set({ squareCheckoutUrl: null, paymentStatus: "unpaid", updatedAt: new Date() })
        .where(and(eq(orders.id, order.id), eq(orders.squarePaymentLinkId, order.squarePaymentLinkId)))
        .catch(() => {});
    } else if (outcome.outcome === "skipped") result.skipped++;
    else result.failed++;
  }
  return result;
}

/** Expiry sweep: links older than the TTL are deactivated (app-side expiry). */
export async function expireStalePaymentLinks(opts: {
  now?: Date;
  env?: NodeJS.ProcessEnv;
  db?: Db;
  fetchFn?: typeof fetch;
  limit?: number;
} = {}): Promise<OutstandingLinkSweepResult> {
  const env = opts.env ?? process.env;
  const staleBefore = new Date((opts.now ?? new Date()).getTime() - paymentLinkTtlHours(env) * 3600_000);
  return deactivateOutstandingPaymentLinks({
    reason: "expired", staleBefore, db: opts.db, fetchFn: opts.fetchFn, env, limit: opts.limit,
  });
}

/** C1: persist the full verified payload while payments are paused. */
export async function holdSquareEvent(db: Db, event: any, rawBody: string): Promise<"held" | "duplicate"> {
  const eventId: string = event?.event_id ?? "noid-" + randomUUID();
  try {
    await db.insert(heldWebhookEvents).values({ provider: "square", eventId, eventType: String(event?.type ?? "unknown").slice(0, 100), payload: rawBody, status: "held" });
    return "held";
  } catch (err) {
    if (isDuplicateKeyError(err)) return "duplicate";
    throw err;
  }
}

export type HeldReplayAttempt = {
  replayed: boolean;
  outcome?: SquareEventOutcome;
};

/**
 * Progress through every outstanding held event in bounded id-cursor batches.
 * The cursor is the starvation guard: unresolved dead letters at the front of
 * the queue stay outstanding, but they cannot hide later reconcilable rows
 * from the same replay call. Each loaded row is attempted at most once.
 */
export async function replayHeldEventBatches<T extends { id: number }>(
  loadBatch: (afterId: number, limit: number) => Promise<T[]>,
  attempt: (row: T) => Promise<HeldReplayAttempt>,
  batchSize = 500
): Promise<{ replayed: number; failed: number; outcomes: Record<string, number>; attempted: number }> {
  const limit = Math.max(1, Math.min(500, Math.floor(batchSize) || 500));
  let afterId = 0;
  let replayed = 0;
  let failed = 0;
  let attempted = 0;
  const outcomes: Record<string, number> = {};

  for (;;) {
    const batch = await loadBatch(afterId, limit);
    if (!batch.length) break;

    for (const row of batch) {
      if (!Number.isSafeInteger(row.id) || row.id <= afterId) {
        throw new Error("Held-event replay cursor did not advance");
      }
      afterId = row.id;
      attempted++;
      const result = await attempt(row);
      if (result.outcome) outcomes[result.outcome] = (outcomes[result.outcome] ?? 0) + 1;
      if (result.replayed) replayed++;
      else failed++;
    }

    if (batch.length < limit) break;
  }

  return { replayed, failed, outcomes, attempted };
}

/**
 * C1: replay held events through the same idempotent handler. Dead-letter
 * events (amount_mismatch / order_not_found) replay too, but a replay that
 * still cannot reconcile stays dead_letter and counts as failed — it is
 * never marked replayed/reconciled. Replay walks the whole outstanding
 * queue in bounded batches so early dead letters cannot starve later rows.
 */
export async function replayHeldSquareEvents(
  deps: SquareEventDeps & { heldReplayBatchSize?: number } = {}
): Promise<{ replayed: number; failed: number; outcomes: Record<string, number> }> {
  if (await isPaymentsPaused()) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Payments are still paused; lift the kill switch first" });
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

  // Failed/dead-letter replays are retried too: processSquareEvent is idempotent per event id.
  const result = await replayHeldEventBatches(
    async (afterId, limit) => db.select().from(heldWebhookEvents)
      .where(and(
        gt(heldWebhookEvents.id, afterId),
        inArray(heldWebhookEvents.status, ["held", "failed", SQUARE_DEAD_LETTER_STATUS])
      ))
      .orderBy(asc(heldWebhookEvents.id)).limit(limit),
    async (h) => {
      try {
        const outcome = await processSquareEvent(db, JSON.parse(h.payload), deps);
        if (isSquareDeadLetterOutcome(outcome)) {
          await db.update(heldWebhookEvents)
            .set({ status: SQUARE_DEAD_LETTER_STATUS, replayedAt: null, updatedAt: new Date() })
            .where(eq(heldWebhookEvents.id, h.id));
          return { replayed: false, outcome };
        }
        await db.update(heldWebhookEvents)
          .set({ status: "replayed", replayedAt: new Date(), lastError: null })
          .where(eq(heldWebhookEvents.id, h.id));
        return { replayed: true, outcome };
      } catch (err) {
        const replayError = String((err as Error)?.message ?? err).slice(0, 800);
        await db.update(heldWebhookEvents)
          .set({ status: h.status === SQUARE_DEAD_LETTER_STATUS ? SQUARE_DEAD_LETTER_STATUS : "failed",
            lastError: h.status === SQUARE_DEAD_LETTER_STATUS
              ? JSON.stringify({ reason: deadLetterOutcomeFromRecord(h.lastError), replayError }).slice(0, 1000)
              : replayError.slice(0, 1000),
            updatedAt: new Date() })
          .where(eq(heldWebhookEvents.id, h.id));
        return { replayed: false };
      }
    },
    deps.heldReplayBatchSize
  );

  if (result.attempted) {
    await addReceipt({ kind: "square_webhook", channel: "square", status: result.failed ? "failed" : "sent", actor: "owner",
      detail: "Replayed " + result.replayed + " held event(s), " + result.failed + " failed/dead-letter" }).catch(() => {});
  }
  return { replayed: result.replayed, failed: result.failed, outcomes: result.outcomes };
}

export async function listHeldSquareEvents(limit = 100) {
  const db = await getDb();
  if (!db) return [];
  const fields = { id: heldWebhookEvents.id, eventId: heldWebhookEvents.eventId, eventType: heldWebhookEvents.eventType,
    status: heldWebhookEvents.status, lastError: heldWebhookEvents.lastError, createdAt: heldWebhookEvents.createdAt, replayedAt: heldWebhookEvents.replayedAt };
  // Outstanding work first: a dead-letter must never be buried behind a
  // long history of replayed rows in the owner view.
  const outstanding = await db.select(fields).from(heldWebhookEvents)
    .where(inArray(heldWebhookEvents.status, ["held", "failed", SQUARE_DEAD_LETTER_STATUS]))
    .orderBy(asc(heldWebhookEvents.id)).limit(limit);
  if (outstanding.length >= limit) return outstanding;
  const replayed = await db.select(fields).from(heldWebhookEvents)
    .where(eq(heldWebhookEvents.status, "replayed"))
    .orderBy(asc(heldWebhookEvents.id)).limit(limit - outstanding.length);
  return [...outstanding, ...replayed];
}

/**
 * H1: owner refund. Allowed up to the remaining refundable amount; the order
 * becomes refunded / partially_refunded only when Square reports COMPLETED
 * (synchronously here, or later via refund.updated).
 */
export async function requestRefund(input: { orderId: number; amountCents?: number }, deps: { fetchFn?: typeof fetch } = {}) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });
  const reserved = await db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, input.orderId)).for("update");
    if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
    if (!["paid", "partially_refunded"].includes(order.paymentStatus ?? "") || !order.squarePaymentId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Order has no completed Square payment to refund" });
    }
    const existing = await tx.select().from(refunds).where(eq(refunds.orderId, order.id));
    // An earlier attempt whose outcome Square never confirmed (timeout / 5xx)
    // stays reserved. Retrying re-sends it with the ORIGINAL idempotency key,
    // so Square can never create a second refund for the same request.
    const unconfirmed = existing.find((r) => r.status === "pending" && !r.squareRefundId && r.actor === "owner");
    if (unconfirmed) {
      if (input.amountCents !== undefined && input.amountCents !== unconfirmed.amountCents) {
        throw new TRPCError({ code: "CONFLICT", message: "An unconfirmed refund of " + unconfirmed.amountCents + " cents is still pending with Square; retry that amount first" });
      }
      return { refundRowId: unconfirmed.id, idempotencyKey: unconfirmed.idempotencyKey, amountCents: unconfirmed.amountCents,
        squarePaymentId: order.squarePaymentId, orderId: order.id, retry: true };
    }
    const remaining = refundableRemainder(toCents(order.total), existing);
    const amountCents = input.amountCents ?? remaining;
    if (amountCents <= 0) throw new TRPCError({ code: "BAD_REQUEST", message: "Nothing left to refund" });
    if (amountCents > remaining) throw new TRPCError({ code: "BAD_REQUEST", message: "Refund exceeds the remaining refundable amount (" + remaining + " cents)" });
    const idempotencyKey = randomUUID(); // 36 chars, unique per refund (Square limit 45)
    const r: any = await tx.insert(refunds).values({ orderId: order.id, idempotencyKey, amountCents, status: "pending", actor: "owner" });
    return { refundRowId: Number(r?.[0]?.insertId ?? 0), idempotencyKey, amountCents, squarePaymentId: order.squarePaymentId, orderId: order.id, retry: false };
  });

  let result: { refundId: string; status: string };
  try {
    result = await createSquareRefund({ squarePaymentId: reserved.squarePaymentId, amountCents: reserved.amountCents,
      orderId: reserved.orderId, idempotencyKey: reserved.idempotencyKey, fetchFn: deps.fetchFn });
  } catch (err) {
    if (err instanceof SquareRefundError && err.definitive) {
      // Square rejected it outright: release the reservation.
      await db.update(refunds).set({ status: "failed", updatedAt: new Date() })
        .where(and(eq(refunds.id, reserved.refundRowId), eq(refunds.status, "pending"), isNull(refunds.squareRefundId)));
      throw new TRPCError({ code: "BAD_GATEWAY" as any, message: "Square rejected the refund; nothing was changed on the order" });
    }
    // Ambiguous (timeout, network, 5xx): Square may have accepted it. Keep the
    // reservation so the cents stay committed; Square's refund webhook or a
    // retry with the same idempotency key settles it.
    console.error("[refund] outcome unknown for order " + reserved.orderId + "; reservation kept", safeError(err));
    throw new TRPCError({ code: "BAD_GATEWAY" as any, message: "Square did not confirm the refund. It stays reserved; retry to resend it safely with the same key, or wait for Square's update" });
  }
  const status = mapSquareRefundStatus(result.status);
  const [current] = await db.select().from(refunds).where(eq(refunds.id, reserved.refundRowId)).limit(1);
  try {
    await db.update(refunds).set({
      squareRefundId: result.refundId,
      // Never regress a status the webhook may already have finalised.
      ...(current && canUpdateRefundStatus(current.status, status) ? { status } : {}),
      updatedAt: new Date(),
    }).where(eq(refunds.id, reserved.refundRowId));
  } catch (err) {
    if (!isDuplicateKeyError(err)) throw err;
    // The webhook already recorded this Square refund on its own row; drop our
    // reservation so the same cents are not counted twice.
    console.warn("[refund] Square refund " + result.refundId + " already recorded by webhook; releasing reservation " + reserved.refundRowId);
    await db.update(refunds).set({ status: "failed", updatedAt: new Date() }).where(eq(refunds.id, reserved.refundRowId));
  }
  await recomputeOrderRefundState(db, reserved.orderId);
  await addReceipt({ kind: "square_refund", channel: "square", target: String(reserved.orderId), status: "sent",
    providerId: result.refundId, actor: "owner", relatedType: "order", relatedId: reserved.orderId,
    detail: "Refund " + reserved.amountCents + " cents (" + result.status + ")" }).catch(() => {});
  return { success: true, refundId: result.refundId, status: result.status, amountCents: reserved.amountCents };
}

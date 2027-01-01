import { protectedProcedure, adminProcedure, developerProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { getDb, getOrCreateCustomer, getOrderItems, priceItems } from "../db";
import { orders, outboundReceipts } from "../../drizzle/schema";
import { and, eq } from "drizzle-orm";
import { resolvePaymentMode, toCents, computeTotals, type FulfillmentMethod } from "../pricing";
import { getCheckoutSettings, settingsFromSnapshot } from "../storefront";
import { addReceipt } from "../opsStore";
import { PAYMENTS_PAUSED_MESSAGE } from "../phase4";
import { createSquarePaymentLink } from "../square";
import { canStartCheckout, payablePaymentStatusPredicate, pendingStatusPredicate } from "../orderState";
import { createHash } from "crypto";
import { deactivateSquarePaymentLinkForOrder, expireStalePaymentLinks, isPaymentsPaused, requestRefund, replayHeldSquareEvents, listHeldSquareEvents, resolveCheckoutLinkConflict, isDemoCheckoutNoOpSuccess, isKnownOrderPaymentLink, checkoutRestartMustAbort } from "../payments";

/**
 * Square checkout (replaces Stripe). The old Stripe procedures
 * (createPaymentIntent / confirmPayment / handleWebhook / refundPayment)
 * are REMOVED — there is no client-callable path that can mark an order
 * paid. Only the signature-verified Square webhook (server/webhook.ts)
 * can do that.
 */
export const paymentRouter = router({
  /**
   * Start checkout for an order the caller owns.
   * Demo mode: returns { mode: "demo", checkoutUrl: null } — order stays
   * pending/unpaid, no charge. Square mode: returns hosted checkout URL.
   */
  createCheckout: protectedProcedure
    .input(z.object({ orderId: z.number().int().positive() }))
    .mutation(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Customer not found" });

      const rows = await db.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
      const order = rows[0];
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
      if (order.customerId !== customer.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Unauthorized" });
      }
      // H2: only open, unpaid orders can (re)start checkout.
      const allowed = canStartCheckout(order);
      if (!allowed.ok) {
        throw new TRPCError({ code: "BAD_REQUEST", message: allowed.reason ?? "Checkout not available" });
      }

      // Audit High 3: app-side link expiry sweep (Square links never expire
      // natively), even while paused/demo. Bounded; failures receipted downstream.
      await expireStalePaymentLinks({ db, limit: 50 }).catch(() => null);
      // H9: fail closed - unreadable settings count as paused.
      const paused = await isPaymentsPaused();
      const mode = resolvePaymentMode(process.env, paused);
      if (mode === "demo") {
        await addReceipt({ kind: "square_checkout", channel: "square", target: String(order.id),
          status: paused ? "held" : "not_connected", actor: "system",
          relatedType: "order", relatedId: order.id,
          detail: paused ? "Payments kill switch ON — checkout paused, no charge" : "Demo mode — no charge" });
        const demoRes: any = await db
          .update(orders)
          .set({ paymentProvider: "demo", paymentStatus: "unpaid", updatedAt: new Date() })
          .where(and(eq(orders.id, order.id), pendingStatusPredicate(orders.status),
            payablePaymentStatusPredicate(orders.paymentStatus)));
        if (Number(demoRes?.[0]?.affectedRows ?? demoRes?.affectedRows ?? 0) === 0) {
          // Same-second retry writes identical values: MySQL reports zero
          // changed rows even though the order is still payable. Verify the
          // fresh state before calling it a conflict.
          const freshRows = await db.select().from(orders).where(eq(orders.id, order.id)).limit(1)
            .catch(() => []);
          if (!isDemoCheckoutNoOpSuccess(freshRows[0])) {
            throw new TRPCError({ code: "CONFLICT", message: "Order changed; reload and try again" });
          }
        }
        return {
          mode: "demo" as const,
          checkoutUrl: null,
          orderId: order.id,
          message: paused ? PAYMENTS_PAUSED_MESSAGE : "Demo mode: order recorded, no charge was made.",
          paymentsPaused: paused,
        };
      }

      // Re-price from DB order items with the settings snapshot taken at
      // order time (legacy orders fall back to current owner settings);
      // never trust stored client-era totals blindly. Unconfirmed settings
      // or a changed catalog total blocks checkout plainly.
      // In-person POS sales are collected at the counter (tap/terminal/
      // link/cash), never through online checkout; custom-amount lines
      // have no catalog product to re-price here.
      if (order.channel === "in_person") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "In-person sales are paid at the counter, not through online checkout." });
      }
      const items = await getOrderItems(order.id);
      if (items.some((i) => !i.productId)) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This order has custom lines and cannot use online checkout." });
      }
      const settings = settingsFromSnapshot(order.settingsSnapshot) ?? (await getCheckoutSettings());
      const method = (order.fulfillmentMethod ?? "shipping") as FulfillmentMethod;
      let lines;
      let totals;
      try {
        lines = await priceItems(
          items.map((i) => ({
            productId: i.productId!,
            variantId: i.variantId ?? undefined,
            quantity: i.quantity,
            personalization: (i.personalization as any) ?? undefined,
            customizationData: i.customizationData,
          })),
          settings,
        );
        totals = computeTotals(lines, settings, method);
      } catch (e) {
        if (e instanceof TRPCError) throw e;
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: e instanceof Error ? e.message : "Checkout is not available right now.",
        });
      }
      if (totals.totalCents !== toCents(order.total)) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Order total does not match current server pricing; please re-place the order.",
        });
      }

      const redirectUrl =
        process.env.SQUARE_REDIRECT_URL ||
        (process.env.VITE_FRONTEND_URL
          ? `${process.env.VITE_FRONTEND_URL.replace(/\/$/, "")}/order-confirmation/${order.id}`
          : undefined);

      const previousPaymentLinkId = order.squarePaymentLinkId;
      const link = await createSquarePaymentLink({
        // A prior link may have been deactivated (pause/archive/expiry);
        // rotate the idempotency key so Square cannot return the dead link.
        idempotencySuffix: previousPaymentLinkId
          ? createHash("sha256").update(previousPaymentLinkId).digest("hex").slice(0, 12)
          : undefined,
        orderId: order.id,
        lineItems: lines.map((l) => ({ name: l.name, quantity: l.quantity, unitCents: l.unitCents })),
        shippingCents: totals.fulfillmentCents,
        taxCents: totals.taxCents,
        redirectUrl,
      });

      // Checkout restart with a different link: reconcile/deactivate the
      // previous link BEFORE storing the replacement. If the old link was
      // already paid (reconciliation marks the order paid) or its Square
      // payment state cannot be confirmed, abort without storing the new
      // link — the stored old-link ID is preserved so the next attempt
      // rechecks the original instead of returning the replacement blind.
      if (previousPaymentLinkId && previousPaymentLinkId !== link.paymentLinkId) {
        const previous = await deactivateSquarePaymentLinkForOrder(
          { id: order.id, squarePaymentLinkId: previousPaymentLinkId }, "superseded", { db });
        if (checkoutRestartMustAbort(previous)) {
          await deactivateSquarePaymentLinkForOrder(
            { id: order.id, squarePaymentLinkId: link.paymentLinkId }, "superseded", { db });
          throw new TRPCError({ code: "CONFLICT", message: previous.squarePaid || previous.reconciledPaymentId ? "Order already paid; checkout closed" : "Previous checkout could not be reconciled; try again" });
        }
      }

      // Conditional: a checkout in flight while the order is paid/cancelled
      // must never resurrect it to awaiting_payment with a fresh live link.
      const linkRes: any = await db
        .update(orders)
        .set({
          paymentProvider: "square",
          paymentStatus: "awaiting_payment",
          squarePaymentLinkId: link.paymentLinkId,
          squareOrderId: link.squareOrderId ?? null,
          squareCheckoutUrl: link.checkoutUrl,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, order.id), pendingStatusPredicate(orders.status),
          payablePaymentStatusPredicate(orders.paymentStatus)));
      if (Number(linkRes?.[0]?.affectedRows ?? linkRes?.affectedRows ?? 0) === 0) {
        // No-op update. Square link creation is idempotent per order, so a
        // concurrent checkout may already have stored this exact link and
        // handed its URL out: reuse it instead of deactivating the shared
        // stored link. Only a settled order or a different stored link
        // makes this link superseded; an unreadable order deactivates
        // nothing (the link may be shared).
        const freshRows = await db.select().from(orders).where(eq(orders.id, order.id)).limit(1)
          .catch(() => []);
        const decision = resolveCheckoutLinkConflict(freshRows[0], link);
        if (decision.action === "reuse") {
          return { mode: "square" as const, checkoutUrl: decision.checkoutUrl, orderId: order.id, message: null, paymentsPaused: false };
        }
        if (decision.deactivateLink) {
          await deactivateSquarePaymentLinkForOrder(
            { id: order.id, squarePaymentLinkId: link.paymentLinkId }, "superseded", { db });
        }
        throw new TRPCError({ code: "CONFLICT", message: "Order changed; reload and try again" });
      }
      await addReceipt({ kind: "square_checkout", channel: "square", target: String(order.id),
        status: "sent", providerId: link.paymentLinkId, actor: "system",
        relatedType: "order", relatedId: order.id, detail: "Square payment link created" });
      return { mode: "square" as const, checkoutUrl: link.checkoutUrl, orderId: order.id, message: null, paymentsPaused: false };
    }),

  /** Payment status for an order the caller owns (or admin). */
  getPaymentStatus: protectedProcedure
    .input(z.object({ orderId: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });
      const customer = await getOrCreateCustomer(ctx.user.id);
      const rows = await db.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
      const order = rows[0];
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
      const isAdmin = ["management_admin", "super_admin"].includes(ctx.user.role);
      if (!isAdmin && order.customerId !== customer?.id) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Unauthorized" });
      }
      const paused = await isPaymentsPaused();
      return {
        orderId: order.id,
        status: order.status,
        paymentStatus: order.paymentStatus ?? "unpaid",
        paymentProvider: order.paymentProvider ?? null,
        refundedCents: order.refundedCents ?? 0,
        mode: resolvePaymentMode(process.env, paused),
        paymentsPaused: paused,
      };
    }),

  /**
   * Refund - ADMIN ONLY (H1). Allowed up to the remaining refundable amount
   * (total minus pending/completed refunds). The order only becomes
   * refunded / partially_refunded when Square reports the refund COMPLETED.
   */
  refundPayment: adminProcedure
    .input(
      z.object({
        orderId: z.number().int().positive(),
        amountCents: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input }) => requestRefund(input)),

  /**
   * Owner retry for a Square payment link that failed to deactivate after
   * cancellation, or a superseded link. Never deletes a paid order's stored
   * link (Square would cancel the paid Square order). Idempotent.
   */
  deactivatePaymentLink: developerProcedure
    .input(z.object({
      orderId: z.number().int().positive(),
      // Optional: retry a superseded link that is no longer the stored one.
      paymentLinkId: z.string().trim().min(1).max(255).optional(),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });
      const [order] = await db.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
      const targetLinkId = input.paymentLinkId ?? order.squarePaymentLinkId;
      const paidLike = ["paid", "partially_refunded", "refunded"].includes(order.paymentStatus ?? "");
      const superseded = !!targetLinkId && targetLinkId !== order.squarePaymentLinkId;
      if (superseded) {
        // A supplied ID different from the stored link is trusted only if
        // this order's recorded link history (checkout/deactivation
        // receipts) contains it; otherwise it may be another order's link
        // and deleting it would cancel that Square checkout. Fail closed.
        const history = await db.select({ providerId: outboundReceipts.providerId })
          .from(outboundReceipts)
          .where(and(eq(outboundReceipts.relatedType, "order"),
            eq(outboundReceipts.relatedId, order.id),
            eq(outboundReceipts.providerId, targetLinkId!)))
          .limit(1).catch(() => []);
        if (!isKnownOrderPaymentLink({
          targetLinkId, currentLinkId: order.squarePaymentLinkId,
          knownLinkIds: history.map((h) => h.providerId),
        })) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Payment link ID is not recorded for this order; refusing to deactivate an unverified link" });
        }
      }
      // Square DELETE cancels the associated Square order: never delete the
      // stored link of a paid order. Cancelled orders and superseded links
      // (separate unpaid Square checkout orders) are safe to deactivate.
      if (paidLike && !superseded) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "A paid order's Square payment link must not be deleted; Square would cancel the paid Square order" });
      }
      if (order.status !== "cancelled" && !superseded) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Payment link can be deactivated only after the order is cancelled or the link is superseded" });
      }
      return deactivateSquarePaymentLinkForOrder(
        { id: order.id, squarePaymentLinkId: targetLinkId }, "owner_retry", { db });
    }),

  /** Audit High 3: deactivate payment links past their TTL (owner or developer). */
  expireStalePaymentLinks: adminProcedure
    .input(z.object({ confirm: z.literal(true) }))
    .mutation(async () => expireStalePaymentLinks()),

  /** C1: Square events stored while payments were paused, plus dead-letters.
   * Owner-visible (audit High 5): Heather must not need Randy to see/replay. */
  heldEvents: adminProcedure.query(async () => listHeldSquareEvents(200)),

  /** C1: replay held events through the same idempotent handler (payments
   * must be unpaused). Owner or Developer; idempotent per event id. */
  replayHeldEvents: adminProcedure
    .input(z.object({ confirm: z.literal(true) }))
    .mutation(async () => replayHeldSquareEvents()),
});

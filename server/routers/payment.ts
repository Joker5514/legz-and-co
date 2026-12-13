import { protectedProcedure, adminProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { getDb, getOrCreateCustomer, getOrderItems, priceItems } from "../db";
import { orders } from "../../drizzle/schema";
import { eq } from "drizzle-orm";
import { resolvePaymentMode, toCents, computeTotals } from "../pricing";
import { getSettings, addReceipt } from "../opsStore";
import { paymentsKillSwitchEnv, PAYMENTS_PAUSED_MESSAGE } from "../phase4";
import { createSquarePaymentLink, createSquareRefund } from "../square";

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
      if (order.paymentStatus === "paid") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Order already paid" });
      }

      const settings = await getSettings().catch(() => null);
      const paused = !!settings?.paymentsKillSwitch || paymentsKillSwitchEnv();
      const mode = resolvePaymentMode(process.env, !!settings?.paymentsKillSwitch);
      if (mode === "demo") {
        await addReceipt({ kind: "square_checkout", channel: "square", target: String(order.id),
          status: paused ? "held" : "not_connected", actor: "system",
          relatedType: "order", relatedId: order.id,
          detail: paused ? "Payments kill switch ON — checkout paused, no charge" : "Demo mode — no charge" });
        await db
          .update(orders)
          .set({ paymentProvider: "demo", paymentStatus: "unpaid", updatedAt: new Date() })
          .where(eq(orders.id, order.id));
        return {
          mode: "demo" as const,
          checkoutUrl: null,
          orderId: order.id,
          message: paused ? PAYMENTS_PAUSED_MESSAGE : "Demo mode: order recorded, no charge was made.",
          paymentsPaused: paused,
        };
      }

      // Re-price from DB order items; never trust stored client-era totals blindly.
      const items = await getOrderItems(order.id);
      const lines = await priceItems(
        items.map((i) => ({
          productId: i.productId,
          variantId: i.variantId ?? undefined,
          quantity: i.quantity,
        }))
      );
      const totals = computeTotals(lines);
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

      const link = await createSquarePaymentLink({
        orderId: order.id,
        lineItems: lines.map((l) => ({ name: l.name, quantity: l.quantity, unitCents: l.unitCents })),
        shippingCents: totals.shippingCents,
        taxCents: totals.taxCents,
        redirectUrl,
      });

      await db
        .update(orders)
        .set({
          paymentProvider: "square",
          paymentStatus: "awaiting_payment",
          squarePaymentLinkId: link.paymentLinkId,
          squareOrderId: link.squareOrderId ?? null,
          squareCheckoutUrl: link.checkoutUrl,
          updatedAt: new Date(),
        })
        .where(eq(orders.id, order.id));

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
      const settings = await getSettings().catch(() => null);
      return {
        orderId: order.id,
        status: order.status,
        paymentStatus: order.paymentStatus ?? "unpaid",
        paymentProvider: order.paymentProvider ?? null,
        mode: resolvePaymentMode(process.env, !!settings?.paymentsKillSwitch),
        paymentsPaused: !!settings?.paymentsKillSwitch || paymentsKillSwitchEnv(),
      };
    }),

  /**
   * Refund — ADMIN ONLY. Verifies the Square payment belongs to this
   * order (stored squarePaymentId) and caps at the order total.
   */
  refundPayment: adminProcedure
    .input(
      z.object({
        orderId: z.number().int().positive(),
        amountCents: z.number().int().positive().optional(),
      })
    )
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database connection failed" });
      const rows = await db.select().from(orders).where(eq(orders.id, input.orderId)).limit(1);
      const order = rows[0];
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
      if (order.paymentStatus !== "paid" || !order.squarePaymentId) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Order has no completed Square payment to refund" });
      }
      const paidCents = toCents(order.total);
      const amountCents = input.amountCents ?? paidCents;
      if (amountCents > paidCents) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "Refund exceeds paid amount" });
      }
      const refund = await createSquareRefund({
        squarePaymentId: order.squarePaymentId,
        amountCents,
        orderId: order.id,
      });
      await db
        .update(orders)
        .set({
          status: amountCents === paidCents ? "refunded" : order.status,
          paymentStatus: amountCents === paidCents ? "refunded" : "partially_refunded",
          updatedAt: new Date(),
        })
        .where(eq(orders.id, order.id));
      await addReceipt({ kind: "square_refund", channel: "square", target: String(order.id),
        status: "sent", providerId: refund.refundId, actor: "owner",
        relatedType: "order", relatedId: order.id, detail: `Refund ${amountCents} cents (${refund.status})` });
      return { success: true, refundId: refund.refundId, status: refund.status, amountCents };
    }),
});

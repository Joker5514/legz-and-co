import { adminProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, isNull, like, or, sql, inArray, count } from "drizzle-orm";
import { getAuditLogs, getAuditLogActions, getDb } from "../db";
import { todayStats, listTickets } from "../opsStore";
import { resolvePaymentMode, toCents } from "../pricing";
import { auditLogs,
  orders, orderItems, products, productVariants, customers, users, addresses, refunds, productionJobs, heldWebhookEvents,
} from "../../drizzle/schema";
import { ORDER_STATUSES, canTransitionOrderStatus, refundableRemainder } from "../orderState";
import { isPaymentsPaused, runCancellationLinkCleanup, SQUARE_DEAD_LETTER_STATUS } from "../payments";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  return db;
}

/**
 * Owner admin API (H6). Every screen under /admin reads from here, never
 * from hard-coded sample data.
 */
export const adminRouter = router({
  auditLogs: adminProcedure
    .input(z.object({
      limit: z.number().min(1).max(100).default(50),
      offset: z.number().min(0).default(0),
      action: z.string().trim().max(255).optional(),
      search: z.string().trim().max(100).optional(),
    }))
    .query(async ({ input }) => getAuditLogs(input.limit, input.offset, { action: input.action || undefined, search: input.search || undefined })),

  auditLogActions: adminProcedure.query(async () => getAuditLogActions()),

  getDashboardStats: adminProcedure.query(async () => {
    const stats = await todayStats();
    const tickets = await listTickets(100);
    const paused = await isPaymentsPaused();
    return {
      ordersToday: stats.ordersToday,
      revenueToday: stats.revenueToday,
      paymentMode: resolvePaymentMode(process.env, paused),
      openTickets: tickets.filter((t) => t.status === "open" || t.status === "in_progress").length,
      demoData: stats.demo,
      lastUpdated: new Date(),
    };
  }),

  /** Real business summary for the admin dashboard. */
  summary: adminProcedure.query(async () => {
    const db = await requireDb();
    const [orderAgg] = await db.select({
      total: count(),
      paidCents: sql<string>`coalesce(sum(case when ${orders.paymentStatus} in ('paid','partially_refunded','refunded') then round(${orders.total} * 100) - ${orders.refundedCents} else 0 end), 0)`,
      awaitingFulfilment: sql<string>`coalesce(sum(case when ${orders.status} in ('confirmed','processing') then 1 else 0 end), 0)`,
      unpaid: sql<string>`coalesce(sum(case when ${orders.paymentStatus} in ('unpaid','awaiting_payment') and ${orders.status} = 'pending' then 1 else 0 end), 0)`,
    }).from(orders);
    const [custAgg] = await db.select({ n: count() }).from(customers);
    const [heldAgg] = await db.select({ n: count() }).from(heldWebhookEvents)
      .where(inArray(heldWebhookEvents.status, ["held", "failed", SQUARE_DEAD_LETTER_STATUS]));
    const [pendingRefunds] = await db.select({ n: count() }).from(refunds).where(eq(refunds.status, "pending"));
    const recent = await db.select({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status, paymentStatus: orders.paymentStatus,
      total: orders.total, createdAt: orders.createdAt }).from(orders).orderBy(desc(orders.createdAt)).limit(5);
    return {
      totalOrders: Number(orderAgg?.total ?? 0),
      netPaidCents: Number(orderAgg?.paidCents ?? 0),
      awaitingFulfilment: Number(orderAgg?.awaitingFulfilment ?? 0),
      unpaidOpen: Number(orderAgg?.unpaid ?? 0),
      customers: Number(custAgg?.n ?? 0),
      heldPaymentEvents: Number(heldAgg?.n ?? 0),
      pendingRefunds: Number(pendingRefunds?.n ?? 0),
      paymentsPaused: await isPaymentsPaused(),
      recent,
    };
  }),

  orders: router({
    list: adminProcedure
      .input(z.object({
        status: z.enum(ORDER_STATUSES).optional(),
        paymentStatus: z.string().max(30).optional(),
        search: z.string().trim().max(100).optional(),
        limit: z.number().int().min(1).max(100).default(50),
        offset: z.number().int().min(0).default(0),
      }).default({ limit: 50, offset: 0 }))
      .query(async ({ input }) => {
        const db = await requireDb();
        const conds = [];
        if (input.status) conds.push(eq(orders.status, input.status));
        if (input.paymentStatus) conds.push(eq(orders.paymentStatus, input.paymentStatus));
        if (input.search) {
          const q = "%" + input.search.replace(/[%_\\]/g, "") + "%";
          // Only a search that is entirely digits (optionally "#123") is treated as an order id.
          const idMatch = /^#?(\d+)$/.exec(input.search);
          const asId = idMatch ? Number(idMatch[1]) : NaN;
          conds.push(or(like(orders.orderNumber, q), like(orders.contactEmail, q), like(users.email, q), like(users.name, q),
            ...(Number.isInteger(asId) && asId > 0 ? [eq(orders.id, asId)] : []))!);
        }
        const where = conds.length ? and(...conds) : undefined;
        const rows = await db.select({
          id: orders.id, orderNumber: orders.orderNumber, status: orders.status, paymentStatus: orders.paymentStatus,
          paymentProvider: orders.paymentProvider, total: orders.total, refundedCents: orders.refundedCents,
          contactEmail: orders.contactEmail, contactPhone: orders.contactPhone,
          fulfillmentMethod: orders.fulfillmentMethod,
          createdAt: orders.createdAt, customerName: users.name, customerEmail: users.email,
          shippingAddressId: orders.shippingAddressId,
        }).from(orders)
          .leftJoin(customers, eq(orders.customerId, customers.id))
          .leftJoin(users, eq(customers.userId, users.id))
          .where(where).orderBy(desc(orders.createdAt), desc(orders.id)).limit(input.limit).offset(input.offset);
        const [agg] = await db.select({ n: count() }).from(orders)
          .leftJoin(customers, eq(orders.customerId, customers.id))
          .leftJoin(users, eq(customers.userId, users.id)).where(where);
        const byStatus = await db.select({ status: orders.status, n: count() }).from(orders).groupBy(orders.status);
        return { rows, total: Number(agg?.n ?? 0), byStatus: Object.fromEntries(byStatus.map((b) => [b.status ?? "pending", Number(b.n)])) };
      }),

    get: adminProcedure.input(z.object({ id: z.number().int().positive() })).query(async ({ input }) => {
      const db = await requireDb();
      const [order] = await db.select().from(orders).where(eq(orders.id, input.id)).limit(1);
      if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
      const items = await db.select({
        id: orderItems.id, productId: orderItems.productId, productName: products.name, variantName: productVariants.name,
        quantity: orderItems.quantity, pricePerUnit: orderItems.pricePerUnit, totalPrice: orderItems.totalPrice,
        customizationData: orderItems.customizationData,
        variantSnapshot: orderItems.variantSnapshot,
        personalization: orderItems.personalization,
      }).from(orderItems)
        .leftJoin(products, eq(orderItems.productId, products.id))
        .leftJoin(productVariants, eq(orderItems.variantId, productVariants.id))
        .where(eq(orderItems.orderId, order.id));
      const [address] = order.shippingAddressId
        ? await db.select().from(addresses).where(eq(addresses.id, order.shippingAddressId)).limit(1) : [];
      const [customer] = await db.select({ name: users.name, email: users.email, phone: customers.phone }).from(customers)
        .leftJoin(users, eq(customers.userId, users.id)).where(eq(customers.id, order.customerId ?? -1)).limit(1);
      const refundRows = await db.select().from(refunds).where(eq(refunds.orderId, order.id)).orderBy(desc(refunds.createdAt));
      const [job] = await db.select().from(productionJobs).where(eq(productionJobs.orderId, order.id)).limit(1);
      return {
        order, items, shippingAddress: address ?? null, customer: customer ?? null, refunds: refundRows,
        productionJob: job ?? null,
        refundableCents: ["paid", "partially_refunded"].includes(order.paymentStatus ?? "")
          ? refundableRemainder(toCents(order.total), refundRows) : 0,
      };
    }),

    /** Forward-only fulfilment status changes (C2 state machine). */
    updateStatus: adminProcedure
      .input(z.object({ id: z.number().int().positive(), status: z.enum(ORDER_STATUSES) }))
      .mutation(async ({ input, ctx }) => {
        const db = await requireDb();
        const [order] = await db.select().from(orders).where(eq(orders.id, input.id)).limit(1);
        if (!order) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });
        const check = canTransitionOrderStatus(order, input.status);
        if (!check.ok) throw new TRPCError({ code: "BAD_REQUEST", message: check.reason ?? "Transition not allowed" });
        // Optimistic: only applies if nobody changed the status meanwhile. The
        // audit row is written in the same transaction, so a status change can
        // never persist without its audit record.
        await db.transaction(async (tx) => {
          const res: any = await tx.update(orders).set({ status: input.status, updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), order.status == null ? isNull(orders.status) : eq(orders.status, order.status)));
          if (Number(res?.[0]?.affectedRows ?? 0) === 0) throw new TRPCError({ code: "CONFLICT", message: "Order changed; reload and try again" });
          await tx.insert(auditLogs).values({ userId: ctx.user.id, action: "UPDATE_ORDER_STATUS", entityType: "order", entityId: order.id,
            changes: { from: order.status, to: input.status } });
        });
        // A cancelled order's Square checkout URL must not stay reusable.
        // Deactivation runs after the status commit; a failure is logged,
        // receipted and owner-notified inside the service and never rolls
        // the cancellation back.
        let paymentLinkDeactivation: string | undefined;
        if (input.status === "cancelled") {
          // Re-read: a checkout that landed concurrently may have stored a
          // newer link than the pre-transaction snapshot. The re-read is
          // best-effort: if it fails after the commit, cleanup still runs
          // against the snapshot so deactivation/owner notification happen.
          paymentLinkDeactivation = await runCancellationLinkCleanup({
            db,
            order,
            readFresh: async () => {
              const [fresh] = await db.select().from(orders).where(eq(orders.id, order.id)).limit(1);
              return fresh;
            },
          });
        }
        return { id: order.id, status: input.status, paymentLinkDeactivation };
      }),
  }),

  customers: adminProcedure
    .input(z.object({ search: z.string().trim().max(100).optional(), limit: z.number().int().min(1).max(100).default(50), offset: z.number().int().min(0).default(0) })
      .default({ limit: 50, offset: 0 }))
    .query(async ({ input }) => {
      const db = await requireDb();
      const q = input.search ? "%" + input.search.replace(/[%_\\]/g, "") + "%" : null;
      const where = q ? or(like(users.name, q), like(users.email, q)) : undefined;
      const rows = await db.select({ id: customers.id, name: users.name, email: users.email, phone: customers.phone,
        createdAt: customers.createdAt, lastSignedIn: users.lastSignedIn })
        .from(customers).leftJoin(users, eq(customers.userId, users.id)).where(where)
        .orderBy(desc(customers.createdAt), desc(customers.id)).limit(input.limit).offset(input.offset);
      const ids = rows.map((r) => r.id);
      const stats = ids.length ? await db.select({ customerId: orders.customerId, n: count(),
        spentCents: sql<string>`coalesce(sum(case when ${orders.paymentStatus} in ('paid','partially_refunded') then round(${orders.total} * 100) - ${orders.refundedCents} else 0 end), 0)` })
        .from(orders).where(inArray(orders.customerId, ids)).groupBy(orders.customerId) : [];
      const byId = new Map(stats.map((s) => [s.customerId, s]));
      return rows.map((r) => ({ ...r, orderCount: Number(byId.get(r.id)?.n ?? 0), netSpentCents: Number(byId.get(r.id)?.spentCents ?? 0) }));
    }),
});

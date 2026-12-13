import { adminProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { getAuditLogs } from "../db";
import { todayStats, listTickets } from "../opsStore";
import { resolvePaymentMode } from "../pricing";

/** Real admin router (was fake stats, imported but never mounted). */
export const adminRouter = router({
  auditLogs: adminProcedure
    .input(z.object({ limit: z.number().min(1).max(100).default(50), offset: z.number().min(0).default(0) }))
    .query(async ({ input }) => getAuditLogs(input.limit, input.offset)),
  getDashboardStats: adminProcedure.query(async () => {
    const stats = await todayStats();
    const tickets = await listTickets(100);
    return {
      ordersToday: stats.ordersToday,
      revenueToday: stats.revenueToday,
      paymentMode: resolvePaymentMode(),
      openTickets: tickets.filter((t) => t.status === "open" || t.status === "in_progress").length,
      demoData: stats.demo,
      lastUpdated: new Date(),
    };
  }),
});

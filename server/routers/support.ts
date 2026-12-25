import { desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { supportTickets } from "../../drizzle/schema";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { getDb, getOrCreateCustomer } from "../db";
import { createContactTicket, trackingRateLimited } from "../storefront";

/**
 * Real support/contact intake. Every procedure reads or writes the
 * supportTickets table; nothing fabricates a ticket, count, or success.
 * Public contact requires a name plus a phone or email so the owner can
 * actually reply, and the response states honestly whether an owner
 * alert provider is configured.
 */
const contactInput = z
  .object({
    name: z.string().trim().min(1, "Enter your name.").max(255),
    email: z.string().trim().email("Enter a valid email address.").max(320).optional(),
    phone: z.string().trim().min(7).max(32).optional(),
    message: z.string().trim().min(1, "Enter a message.").max(10000),
    subject: z.string().trim().min(1).max(255).optional(),
    category: z.enum(["order", "product", "shipping", "billing", "other", "contact"]).optional(),
    orderNumber: z.string().trim().min(1).max(50).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.email || v.phone), {
    message: "Enter a phone number or email so the store can reply.",
    path: ["email"],
  });

async function requireDb() {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Support messages are unavailable right now. Please contact the store directly.",
    });
  }
  return db;
}

export const supportRouter = router({
  /** Public contact form: name + phone-or-email + message (+ optional order number). */
  contact: publicProcedure.input(contactInput).mutation(async ({ input, ctx }) => {
    const ip = (ctx.req as any)?.ip ?? ctx.req?.headers?.["x-forwarded-for"] ?? "unknown";
    if (trackingRateLimited(`contact:${ip}`, 10)) {
      throw new TRPCError({
        code: "TOO_MANY_REQUESTS",
        message: "Too many messages sent. Please wait a few minutes and try again.",
      });
    }
    let customerId: number | null = null;
    if (ctx.user) {
      const customer = await getOrCreateCustomer(ctx.user.id).catch(() => null);
      customerId = customer?.id ?? null;
    }
    return createContactTicket({ intake: input, customerId });
  }),

  /** Signed-in ticket (back-compat shape); contact details come from the account. */
  createTicket: protectedProcedure
    .input(
      z
        .object({
          subject: z.string().trim().min(1).max(255),
          description: z.string().trim().min(1).max(10000).optional(),
          message: z.string().trim().min(1).max(10000).optional(),
          category: z.string().trim().max(100).optional(),
          orderNumber: z.string().trim().min(1).max(50).optional(),
          phone: z.string().trim().min(7).max(32).optional(),
        })
        .strict()
        .refine((v) => Boolean(v.description || v.message), {
          message: "Enter a message.",
          path: ["description"],
        }),
    )
    .mutation(async ({ input, ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      const result = await createContactTicket({
        customerId: customer.id,
        intake: {
          name: ctx.user.name?.trim() || "Customer",
          email: ctx.user.email ?? undefined,
          phone: input.phone,
          message: (input.description ?? input.message)!,
          subject: input.subject,
          category: input.category,
          orderNumber: input.orderNumber,
        },
      });
      return { success: true, ...result };
    }),

  listTickets: protectedProcedure.query(async ({ ctx }) => {
    const db = await requireDb();
    const customer = await getOrCreateCustomer(ctx.user.id);
    if (!customer) throw new Error("Failed to create customer");
    return db
      .select()
      .from(supportTickets)
      .where(eq(supportTickets.customerId, customer.id))
      .orderBy(desc(supportTickets.createdAt));
  }),

  getTicket: protectedProcedure
    .input(z.object({ id: z.number().int().positive() }))
    .query(async ({ input, ctx }) => {
      const db = await requireDb();
      const [ticket] = await db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, input.id))
        .limit(1);
      if (!ticket) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
      const isAdmin = ["management_admin", "super_admin"].includes(ctx.user.role);
      if (!isAdmin) {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (ticket.customerId !== customer?.id) {
          throw new TRPCError({ code: "FORBIDDEN", message: "Unauthorized" });
        }
      }
      return ticket;
    }),

  /** Owner-visible inbox of every contact/support ticket. */
  listAllTickets: adminProcedure
    .input(
      z
        .object({
          status: z.enum(["open", "in_progress", "waiting_customer", "resolved", "closed"]).optional(),
          limit: z.number().int().min(1).max(200).default(50),
          offset: z.number().int().min(0).default(0),
        })
        .strict()
        .default({ limit: 50, offset: 0 }),
    )
    .query(async ({ input }) => {
      const db = await requireDb();
      const rows = input.status
        ? await db
            .select()
            .from(supportTickets)
            .where(eq(supportTickets.status, input.status))
            .orderBy(desc(supportTickets.createdAt), desc(supportTickets.id))
            .limit(input.limit)
            .offset(input.offset)
        : await db
            .select()
            .from(supportTickets)
            .orderBy(desc(supportTickets.createdAt), desc(supportTickets.id))
            .limit(input.limit)
            .offset(input.offset);
      return { tickets: rows, total: rows.length };
    }),

  updateTicketStatus: adminProcedure
    .input(
      z
        .object({
          ticketId: z.number().int().positive(),
          status: z.enum(["open", "in_progress", "waiting_customer", "resolved", "closed"]),
        })
        .strict(),
    )
    .mutation(async ({ input }) => {
      const db = await requireDb();
      const [ticket] = await db
        .select()
        .from(supportTickets)
        .where(eq(supportTickets.id, input.ticketId))
        .limit(1);
      if (!ticket) throw new TRPCError({ code: "NOT_FOUND", message: "Ticket not found" });
      await db
        .update(supportTickets)
        .set({
          status: input.status,
          resolvedAt: input.status === "resolved" || input.status === "closed" ? new Date() : null,
          updatedAt: new Date(),
        })
        .where(eq(supportTickets.id, input.ticketId));
      return { success: true, ticketId: input.ticketId, newStatus: input.status };
    }),
});

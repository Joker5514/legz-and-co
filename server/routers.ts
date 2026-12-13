import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router, protectedProcedure, adminProcedure } from "./_core/trpc";
import { paymentRouter } from "./routers/payment";
import { spinnerRouter } from "./routers/spinner";
import { referralRouter } from "./routers/referral";
import { adminRouter } from "./routers/admin";
import { bundlesRouter } from "./routers/bundles";
import { supportRouter } from "./routers/support";
import { designRouter } from "./routers/design";
import { marketingRouter } from "./routers/marketing";
import { assistantRouter } from "./routers/assistant";
import { designGenerationRouter } from "./routers/designGeneration";
import { marketplaceRouter } from "./routers/marketplace";
import { z } from "zod";
import {
  getProducts,
  getProductById,
  getProductVariants,
  getOrCreateCart,
  getCartItems,
  addCartItem,
  removeCartItem,
  updateCartItemQuantity,
  getOrdersByCustomer,
  getOrderById,
  getOrderItems,
  createOrder,
  createOrderItems,
  addToWishlist,
  removeFromWishlist,
  getWishlist,
  createReferral,
  getReferralByCode,
  getReferralsByReferrer,
  getOrCreateLoyaltyAccount,
  addLoyaltyPoints,
  createSupportTicket,
  getSupportTicketsByCustomer,
  getSupportTicketById,
  logAuditAction,
  getAuditLogs,
  getBundles,
  getBundleById,
  getBundleItems,
  getSourcedProductsByProductId,
  getApprovedSourcedProducts,
  getOrCreateCustomer,
  priceItems,
  assertAddressOwned,
} from "./db";
import { computeTotals, formatCents, resolvePaymentMode } from "./pricing";

export const appRouter = router({
  system: systemRouter,
  assistant: assistantRouter,
  designGeneration: designGenerationRouter,
  marketplace: marketplaceRouter,
  auth: router({
    me: publicProcedure.query((opts) => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),

  // ============================================================================
  // PRODUCTS
  // ============================================================================
  products: router({
    list: publicProcedure
      .input(
        z.object({
          limit: z.number().min(1).max(100).default(50),
          offset: z.number().min(0).default(0),
        })
      )
      .query(async ({ input }) => {
        return getProducts(input.limit, input.offset);
      }),

    getById: publicProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const result = await getProductById(input.id);
        return result.length > 0 ? result[0] : null;
      }),

    getVariants: publicProcedure
      .input(z.object({ productId: z.number() }))
      .query(async ({ input }) => {
        return getProductVariants(input.productId);
      }),
  }),

  // ============================================================================
  // CART
  // ============================================================================
  cart: router({
    getOrCreate: protectedProcedure.query(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      return getOrCreateCart(customer.id);
    }),

    getItems: protectedProcedure.query(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      const cart = await getOrCreateCart(customer.id);
      if (!cart) throw new Error("Failed to create cart");
      return getCartItems(cart.id);
    }),

    addItem: protectedProcedure
      .input(
        z.object({
          productId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(999),
          variantId: z.number().int().positive().optional(),
          customizationData: z.any().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        const cart = await getOrCreateCart(customer.id);
        if (!cart) throw new Error("Failed to create cart");

        // Price comes from the DB, never the client.
        const [line] = await priceItems([
          { productId: input.productId, variantId: input.variantId, quantity: input.quantity },
        ]);

        await addCartItem(
          cart.id,
          input.productId,
          input.quantity,
          formatCents(line.unitCents),
          input.variantId,
          input.customizationData
        );

        return { success: true };
      }),

    removeItem: protectedProcedure
      .input(z.object({ cartItemId: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        await removeCartItem(input.cartItemId, customer.id);
        return { success: true };
      }),

    updateQuantity: protectedProcedure
      .input(z.object({ cartItemId: z.number().int().positive(), quantity: z.number().int().min(1).max(999) }))
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        await updateCartItemQuantity(input.cartItemId, input.quantity, customer.id);
        return { success: true };
      }),
  }),

  // ============================================================================
  // ORDERS
  // ============================================================================
  orders: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      return getOrdersByCustomer(customer.id);
    }),

    getById: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input, ctx }) => {
        const order = await getOrderById(input.id);
        if (order.length === 0) throw new Error("Order not found");

        const customer = await getOrCreateCustomer(ctx.user.id);
        if (order[0].customerId !== customer?.id) {
          throw new Error("Unauthorized");
        }

        const items = await getOrderItems(input.id);
        return { ...order[0], items };
      }),

    create: protectedProcedure
      .input(
        z.object({
          shippingAddressId: z.number().int().positive().optional(),
          billingAddressId: z.number().int().positive().optional(),
          items: z
            .array(
              z.object({
                productId: z.number().int().positive(),
                variantId: z.number().int().positive().optional(),
                quantity: z.number().int().min(1).max(999),
                customizationData: z.any().optional(),
              })
            )
            .min(1),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        if (input.shippingAddressId) await assertAddressOwned(input.shippingAddressId, customer.id);
        if (input.billingAddressId) await assertAddressOwned(input.billingAddressId, customer.id);

        // Server-side pricing from DB — client money fields do not exist here.
        const lines = await priceItems(input.items);
        const totals = computeTotals(lines);
        const mode = resolvePaymentMode();

        const created = await createOrder(customer.id, {
          subtotal: formatCents(totals.subtotalCents),
          shippingCost: formatCents(totals.shippingCents),
          taxCost: formatCents(totals.taxCents),
          discountAmount: formatCents(totals.discountCents),
          total: formatCents(totals.totalCents),
          shippingAddressId: input.shippingAddressId,
          billingAddressId: input.billingAddressId,
          status: "pending",
          paymentProvider: mode === "demo" ? "demo" : "square",
          paymentStatus: "unpaid",
          notes: mode === "demo" ? "Demo order — no charge made." : undefined,
        });

        await createOrderItems(
          lines.map((line, i) => ({
            orderId: created.id,
            productId: line.productId,
            variantId: line.variantId,
            quantity: line.quantity,
            customizationData: input.items[i].customizationData,
            pricePerUnit: formatCents(line.unitCents),
            totalPrice: formatCents(line.totalCents),
          }))
        );

        await logAuditAction(ctx.user.id, "CREATE_ORDER", "order", created.id, {
          items: input.items,
          totalCents: totals.totalCents,
          paymentMode: mode,
        });

        const rows = await getOrderById(created.id);
        return { ...rows[0], paymentMode: mode };
      }),
  }),

  // ============================================================================
  // WISHLIST
  // ============================================================================
  wishlist: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      return getWishlist(customer.id);
    }),

    add: protectedProcedure
      .input(z.object({ productId: z.number(), variantId: z.number().optional() }))
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");

        await addToWishlist(customer.id, input.productId, input.variantId);
        return { success: true };
      }),

    remove: protectedProcedure
      .input(z.object({ productId: z.number() }))
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");

        await removeFromWishlist(customer.id, input.productId);
        return { success: true };
      }),
  }),

  // ============================================================================
  // REFERRALS
  // ============================================================================
  referrals: router({
    generateCode: protectedProcedure.mutation(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");

      const code = `REF-${ctx.user.id}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
      await createReferral(customer.id, code);

      return { code };
    }),

    list: protectedProcedure.query(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      return getReferralsByReferrer(customer.id);
    }),
  }),

  // ============================================================================
  // LOYALTY
  // ============================================================================
  loyalty: router({
    getAccount: protectedProcedure.query(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      return getOrCreateLoyaltyAccount(customer.id);
    }),

    // Admin-only: customers can no longer award themselves arbitrary points.
    addPoints: adminProcedure
      .input(
        z.object({
          customerId: z.number().int().positive(),
          points: z.number().int().min(1).max(100000),
        })
      )
      .mutation(async ({ input }) => {
        await addLoyaltyPoints(input.customerId, input.points);
        return { success: true };
      }),
  }),

  // ============================================================================
  // SUPPORT
  // ============================================================================
  support: router({
    createTicket: protectedProcedure
      .input(
        z.object({
          subject: z.string().min(1),
          description: z.string().min(1),
          category: z.string().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");

        await createSupportTicket(
          customer.id,
          input.subject,
          input.description,
          input.category
        );

        return { success: true };
      }),

    listTickets: protectedProcedure.query(async ({ ctx }) => {
      const customer = await getOrCreateCustomer(ctx.user.id);
      if (!customer) throw new Error("Failed to create customer");
      return getSupportTicketsByCustomer(customer.id);
    }),

    getTicket: protectedProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input, ctx }) => {
        const ticket = await getSupportTicketById(input.id);
        if (ticket.length === 0) throw new Error("Ticket not found");

        const customer = await getOrCreateCustomer(ctx.user.id);
        if (ticket[0].customerId !== customer?.id) {
          throw new Error("Unauthorized");
        }

        return ticket[0];
      }),
  }),

  // ============================================================================
  // BUNDLES
  // ============================================================================
  bundles: router({
    list: publicProcedure
      .input(
        z.object({
          limit: z.number().min(1).max(100).default(50),
          offset: z.number().min(0).default(0),
        })
      )
      .query(async ({ input }) => {
        return getBundles(input.limit, input.offset);
      }),

    getById: publicProcedure
      .input(z.object({ id: z.number() }))
      .query(async ({ input }) => {
        const result = await getBundleById(input.id);
        if (result.length === 0) return null;

        const items = await getBundleItems(input.id);
        return { ...result[0], items };
      }),
  }),

  // ============================================================================
  // SOURCED PRODUCTS
  // ============================================================================
  sourcedProducts: router({
    list: publicProcedure
      .input(
        z.object({
          limit: z.number().min(1).max(100).default(50),
          offset: z.number().min(0).default(0),
        })
      )
      .query(async ({ input }) => {
        return getApprovedSourcedProducts(input.limit, input.offset);
      }),
  }),

  // ============================================================================
  // ADMIN ROUTES
  // ============================================================================
  admin: router({
    auditLogs: adminProcedure
      .input(
        z.object({
          limit: z.number().min(1).max(100).default(50),
          offset: z.number().min(0).default(0),
        })
      )
      .query(async ({ input }) => {
        return getAuditLogs(input.limit, input.offset);
      }),
  }),
  payment: paymentRouter,
  spinner: spinnerRouter,
  referral: referralRouter,
  design: designRouter,
  marketing: marketingRouter,
});

export type AppRouter = typeof appRouter;

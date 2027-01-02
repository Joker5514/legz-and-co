import { safeError } from "./logRedact";
import { COOKIE_NAME } from "@shared/const";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { publicProcedure, router, protectedProcedure, adminProcedure } from "./_core/trpc";
import { paymentRouter } from "./routers/payment";
import { adminRouter } from "./routers/admin";
import { supportRouter } from "./routers/support";
import { assistantRouter } from "./routers/assistant";
import { designGenerationRouter } from "./routers/designGeneration";
import { marketplaceRouter } from "./routers/marketplace";
import { opsRouter } from "./routers/ops";
import { ownerRouter } from "./routers/owner";
import { squareConnectRouter } from "./routers/squareConnect";
import { pluginsRouter } from "./routers/plugins";
import { posRouter } from "./routers/pos";
import { isPaymentsPaused } from "./payments";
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
  addToWishlist,
  removeFromWishlist,
  getWishlist,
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
  createOrderWithItems,
  getAddressById,
} from "./db";
import {
  buildCartQuote,
  checkoutBlockers,
  computeTotals,
  defaultFulfillmentMethod,
  deliveryAreaAllows,
  formatCents,
  normalizePersonalization,
  resolvePaymentMode,
  FULFILLMENT_METHODS,
} from "./pricing";
import {
  alertOwner,
  fulfillmentDetailsForOrder,
  getCheckoutSettings,
  lookupOrderTracking,
  settingsSnapshotForOrder,
  trackingRateLimited,
} from "./storefront";
import { assertMockDemoEnabled } from "./mockGate";
import { TRPCError } from "@trpc/server";

const shippingAddressSchema = z.object({
  fullName: z.string().trim().min(1).max(255),
  street1: z.string().trim().min(1).max(255),
  street2: z.string().trim().max(255).optional(),
  city: z.string().trim().min(1).max(100),
  state: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().min(1).max(20),
  country: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(32).optional(),
});
const customizationSchema = z
  .unknown()
  .optional()
  .refine((v) => v === undefined || JSON.stringify(v).length <= 20_000, {
    message: "Customization data is too large",
  });
const personalizationSchema = z
  .object({
    text: z.string().trim().max(255).nullable().optional(),
    nameAddOn: z.boolean().optional(),
    selected: z.boolean().optional(),
  })
  .strict()
  .optional();
const fulfillmentMethodSchema = z.enum(FULFILLMENT_METHODS);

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

    /**
     * Server-priced cart summary for the cart and checkout pages (read-only).
     * Totals come from the same computeTotals that orders.create charges.
     */
    quote: protectedProcedure
      .input(
        z
          .object({ fulfillmentMethod: fulfillmentMethodSchema.optional() })
          .strict()
          .optional(),
      )
      .query(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        const cart = await getOrCreateCart(customer.id);
        if (!cart) throw new Error("Failed to create cart");
        const items = await getCartItems(cart.id);
        const settings = await getCheckoutSettings();
        const method = input?.fulfillmentMethod ?? defaultFulfillmentMethod(settings);
        if (items.length === 0) return buildCartQuote([], null, { settings, fulfillmentMethod: method });
        try {
          const priced = await priceItems(
            items.map((i) => ({
              productId: i.productId,
              variantId: i.variantId ?? undefined,
              quantity: i.quantity,
              customizationData: i.customizationData,
            })),
            settings,
          );
          return buildCartQuote(items, priced, { settings, fulfillmentMethod: method });
        } catch (e) {
          // Unavailable product/variant/personalization: show the cart with
          // the reason and no totals.
          if (e instanceof TRPCError && (e.code === "BAD_REQUEST" || e.code === "PRECONDITION_FAILED")) {
            const names = new Map<number, string>();
            for (const i of items) {
              if (!names.has(i.productId)) {
                const rows = await getProductById(i.productId).catch(() => []);
                if (rows[0]?.name) names.set(i.productId, rows[0].name);
              }
            }
            return buildCartQuote(items, null, { settings, fulfillmentMethod: method, issue: e.message, names });
          }
          throw e;
        }
      }),

    addItem: protectedProcedure
      .input(
        z.object({
          productId: z.number().int().positive(),
          quantity: z.number().int().min(1).max(999),
          variantId: z.number().int().positive().optional(),
          customizationData: customizationSchema,
          personalization: personalizationSchema,
        })
        .strict()
      )
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        const cart = await getOrCreateCart(customer.id);
        if (!cart) throw new Error("Failed to create cart");
        const settings = await getCheckoutSettings();

        // Price comes from the DB + owner settings, never the client.
        // Variant choice and personalization text are validated here too.
        const [line] = await priceItems(
          [{
            productId: input.productId,
            variantId: input.variantId,
            quantity: input.quantity,
            personalization: input.personalization,
            customizationData: input.customizationData,
          }],
          settings,
        );

        const storedCustomization = {
          ...(input.customizationData && typeof input.customizationData === "object" && !Array.isArray(input.customizationData)
            ? (input.customizationData as Record<string, unknown>)
            : {}),
          ...(line.personalization?.selected
            ? { personalization: line.personalization }
            : {}),
        };
        await addCartItem(
          cart.id,
          input.productId,
          input.quantity,
          formatCents(line.unitCents),
          input.variantId,
          Object.keys(storedCustomization).length ? storedCustomization : undefined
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
      .input(z.object({ id: z.number().int().positive() }))
      .query(async ({ input, ctx }) => {
        const order = await getOrderById(input.id);
        if (order.length === 0) throw new TRPCError({ code: "NOT_FOUND", message: "Order not found" });

        // L5: owner/admins may open any order (docs/legz-and-co.md).
        const isAdmin = ["management_admin", "super_admin"].includes(ctx.user.role);
        if (!isAdmin) {
          const customer = await getOrCreateCustomer(ctx.user.id);
          if (order[0].customerId !== customer?.id) {
            throw new TRPCError({ code: "FORBIDDEN", message: "Unauthorized" });
          }
        }

        const items = await getOrderItems(input.id);
        const shippingAddress = order[0].shippingAddressId ? await getAddressById(order[0].shippingAddressId) : null;
        return { ...order[0], items, shippingAddress };
      }),

    /**
     * Public order tracking: exact order number + checkout email or phone.
     * A wrong contact and a missing order return the same message, and the
     * response contains no address or contact details.
     */
    track: publicProcedure
      .input(
        z
          .object({
            orderNumber: z.string().trim().min(1).max(50),
            contact: z.string().trim().min(3).max(320),
          })
          .strict(),
      )
      .query(async ({ input, ctx }) => {
        const ip = (ctx.req as any)?.ip ?? ctx.req?.headers?.["x-forwarded-for"] ?? "unknown";
        if (trackingRateLimited(`track:${ip}:${input.orderNumber.trim().toUpperCase()}`)) {
          throw new TRPCError({
            code: "TOO_MANY_REQUESTS",
            message: "Too many tracking attempts. Please wait a few minutes and try again.",
          });
        }
        const result = await lookupOrderTracking(input);
        if (!result) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "We couldn't find an order with those details. Check the order number and the email or phone used at checkout.",
          });
        }
        return result;
      }),

    create: protectedProcedure
      .input(
        z
          .object({
            fulfillmentMethod: fulfillmentMethodSchema.default("shipping"),
            shippingAddressId: z.number().int().positive().optional(),
            // Checkout sends the address it collects; it is stored and linked.
            // Pickup orders need no address.
            shippingAddress: shippingAddressSchema.optional(),
            contactEmail: z.string().trim().email().max(320).optional(),
            contactPhone: z.string().trim().min(7).max(32).optional(),
            billingAddressId: z.number().int().positive().optional(),
            // Clear the customer's active cart in the same transaction (C3).
            fromCart: z.boolean().default(false),
            items: z
              .array(
                z.object({
                  productId: z.number().int().positive(),
                  variantId: z.number().int().positive().optional(),
                  quantity: z.number().int().min(1).max(999),
                  // Bounded, JSON-serialisable customization payload.
                  customizationData: customizationSchema,
                  personalization: personalizationSchema,
                }).strict()
              )
              .min(1)
              .max(50),
          })
          .strict()
          .refine(
            (v) => v.fulfillmentMethod === "pickup" || !!v.shippingAddressId || !!v.shippingAddress,
            {
              message: "A delivery/shipping address is required for this fulfillment choice",
              path: ["shippingAddress"],
            },
          )
      )
      .mutation(async ({ ctx, input }) => {
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        if (input.shippingAddressId) await assertAddressOwned(input.shippingAddressId, customer.id);
        if (input.billingAddressId) await assertAddressOwned(input.billingAddressId, customer.id);

        const contactEmail = input.contactEmail ?? ctx.user.email ?? null;
        const contactPhone = input.contactPhone ?? input.shippingAddress?.phone ?? null;
        if (!contactEmail && !contactPhone) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Enter an email or phone number for order updates and tracking.",
          });
        }

        // Owner-confirmed settings drive tax/fees/fulfillment. Unconfirmed
        // or incomplete rules block checkout plainly — no invented amounts.
        const settings = await getCheckoutSettings();
        const method = input.fulfillmentMethod;
        const blockers = checkoutBlockers(settings, method);
        if (blockers.length) {
          throw new TRPCError({ code: "PRECONDITION_FAILED", message: blockers.join(" ") });
        }
        if (method === "delivery") {
          const address = input.shippingAddress;
          // Saved-address delivery is checked after loading it below via the
          // same area rule; inline addresses are checked here.
          if (address && !deliveryAreaAllows(settings.delivery.area ?? "", address)) {
            throw new TRPCError({
              code: "BAD_REQUEST",
              message: `That address is outside the local delivery area (${settings.delivery.area}). Choose pickup or shipping, or contact the store.`,
            });
          }
          if (!address && input.shippingAddressId) {
            const saved = await getAddressById(input.shippingAddressId);
            if (!saved || !deliveryAreaAllows(settings.delivery.area ?? "", saved)) {
              throw new TRPCError({
                code: "BAD_REQUEST",
                message: `That address is outside the local delivery area (${settings.delivery.area}). Choose pickup or shipping, or contact the store.`,
              });
            }
          }
        }

        // Server-side pricing from DB + settings — client money fields do
        // not exist here. Variant and personalization are validated and
        // preserved on the order items.
        const lines = await priceItems(input.items, settings);
        const totals = computeTotals(lines, settings, method);
        const mode = resolvePaymentMode(process.env, await isPaymentsPaused());

        const created = await createOrderWithItems(customer.id, {
          orderData: {
            subtotal: formatCents(totals.subtotalCents),
            shippingCost: formatCents(totals.fulfillmentCents),
            taxCost: formatCents(totals.taxCents),
            discountAmount: formatCents(totals.discountCents),
            total: formatCents(totals.totalCents),
            billingAddressId: input.billingAddressId,
            contactEmail,
            contactPhone,
            fulfillmentMethod: method,
            fulfillmentDetails: fulfillmentDetailsForOrder(settings, method),
            settingsSnapshot: settingsSnapshotForOrder(settings),
            status: "pending",
            paymentProvider: mode === "demo" ? "demo" : "square",
            paymentStatus: "unpaid",
            notes: mode === "demo" ? "Demo order — no charge made." : undefined,
          },
          shippingAddressId: method === "pickup" ? undefined : input.shippingAddressId,
          shippingAddress: method === "pickup" ? undefined : input.shippingAddress,
          addressRequired: method !== "pickup",
          clearCart: input.fromCart,
          items: lines.map((line, i) => ({
            productId: line.productId,
            variantId: line.variantId,
            quantity: line.quantity,
            customizationData: input.items[i].customizationData ?? null,
            variantSnapshot: line.variantSnapshot ?? null,
            personalization: line.personalization ?? null,
            pricePerUnit: formatCents(line.unitCents),
            totalPrice: formatCents(line.totalCents),
          })),
        });

        await logAuditAction(ctx.user.id, "CREATE_ORDER", "order", created.id, {
          items: input.items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId,
            quantity: i.quantity,
            personalization: normalizePersonalization(i),
          })),
          totalCents: totals.totalCents,
          fulfillmentMethod: method,
          paymentMode: mode,
        }).catch((err) => console.error("[orders] audit log failed", err));

        // Owner alert per store settings; failure never fails the order,
        // and the status is reported honestly (sent / not configured).
        const ownerAlert = await alertOwner({
          settings,
          type: "order",
          title: `New order ${created.orderNumber}`,
          body:
            `${lines.map((l) => `${l.name} x${l.quantity}`).join(", ")} — ` +
            `total $${formatCents(totals.totalCents)}, ${method}` +
            (mode === "demo" ? " (demo, no charge)" : "") +
            `. Contact: ${contactEmail ?? contactPhone}`,
          relatedType: "order",
          relatedId: created.id,
        }).catch((err) => {
          console.error("[orders] owner alert failed", safeError(err));
          return { status: "failed" as const, detail: "Owner alert could not be sent." };
        });

        const rows = await getOrderById(created.id);
        return {
          ...rows[0],
          paymentMode: mode,
          fulfillmentMethod: method,
          totals,
          ownerAlertStatus: ownerAlert.status,
        };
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
  // Referral/loyalty programs have no owner-configured earning or
  // redemption rules, so they are gated not-configured in production
  // instead of presenting points/codes as a real program.
  referrals: router({
    generateCode: protectedProcedure.mutation(async (): Promise<{ code: string }> => {
      assertMockDemoEnabled("Referral program");
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Referral program is not configured." });
    }),
    list: protectedProcedure.query(async (): Promise<unknown[]> => {
      assertMockDemoEnabled("Referral program");
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Referral program is not configured." });
    }),
  }),

  loyalty: router({
    getAccount: protectedProcedure.query(
      async (): Promise<{
        id: number; customerId: number; currentPoints: number;
        lifetimePoints: number; tier: string;
      }> => {
      assertMockDemoEnabled("Loyalty program");
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Loyalty program is not configured." });
    }),
    addPoints: adminProcedure
      .input(
        z.object({
          customerId: z.number().int().positive(),
          points: z.number().int().min(1).max(100000),
        })
      )
      .mutation(async () => {
        assertMockDemoEnabled("Loyalty program");
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Loyalty program is not configured." });
      }),
  }),

  // ============================================================================
  // SUPPORT
  // ============================================================================
  support: supportRouter,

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

  admin: adminRouter,
  owner: ownerRouter,
  ops: opsRouter,
  squareConnect: squareConnectRouter,
  payment: paymentRouter,
  pos: posRouter,
  // Modular plugins (OFF by default; core above never depends on these).
  plugins: pluginsRouter,
});

export type AppRouter = typeof appRouter;

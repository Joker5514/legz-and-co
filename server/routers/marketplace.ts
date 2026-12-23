import { router, publicProcedure, protectedProcedure } from "../_core/trpc";
import { z } from "zod";
import { assertMockDemoEnabled } from "../mockGate";

export const marketplaceRouter = router({
  // Import products from external sources (Amazon, Walmart, etc.)
  importProducts: protectedProcedure
    .input(
      z.object({
        source: z.enum(["amazon", "walmart", "etsy"]),
        productUrl: z.string().url(),
        quantity: z.number().min(1),
        margin: z.number().min(0).max(100), // Profit margin percentage
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (ctx.user?.role !== "super_admin" && ctx.user?.role !== "management_admin") {
        throw new Error("Unauthorized");
      }
      assertMockDemoEnabled("Marketplace product import");

      // Mock import logic - a real implementation would call external APIs.
      const importedProduct = {
        id: Math.floor(Math.random() * 10000),
        name: `Imported Product from ${input.source}`,
        description: `Product imported from ${input.source} at ${new Date().toISOString()}`,
        basePrice: 29.99,
        margin: input.margin,
        source: input.source,
        sourceUrl: input.productUrl,
        quantity: input.quantity,
        importedAt: new Date(),
      };

      return {
        success: true,
        product: importedProduct,
        message: `Successfully imported ${importedProduct.name}`,
      };
    }),

  // Calculate profit margin for a product
  calculateMargin: publicProcedure
    .input(
      z.object({
        costPrice: z.number().min(0),
        sellingPrice: z.number().min(0),
      })
    )
    .query(({ input }) => {
      if (input.sellingPrice < input.costPrice) {
        return {
          margin: 0,
          profit: 0,
          warning: "Selling price is below cost price",
        };
      }

      const profit = input.sellingPrice - input.costPrice;
      const margin = (profit / input.sellingPrice) * 100;

      return {
        margin: Math.round(margin * 100) / 100,
        profit: Math.round(profit * 100) / 100,
        warning: margin < 20 ? "Margin is below 20% threshold" : null,
      };
    }),

  // Get imported products
  getImportedProducts: protectedProcedure
    .input(
      z.object({
        source: z.enum(["amazon", "walmart", "etsy"]).optional(),
        limit: z.number().default(50),
        offset: z.number().default(0),
      })
    )
    .query(async ({ input, ctx }) => {
      if (ctx.user?.role !== "super_admin" && ctx.user?.role !== "management_admin") {
        throw new Error("Unauthorized");
      }
      assertMockDemoEnabled("Marketplace imported products");

      // Mock data - a real implementation would query the database.
      const mockProducts = [
        {
          id: 1,
          name: "Imported T-Shirt from Amazon",
          source: "amazon",
          costPrice: 8.99,
          sellingPrice: 24.99,
          margin: 64,
          quantity: 50,
          importedAt: new Date("2024-04-10"),
        },
        {
          id: 2,
          name: "Imported Hoodie from Walmart",
          source: "walmart",
          costPrice: 18.99,
          sellingPrice: 49.99,
          margin: 62,
          quantity: 30,
          importedAt: new Date("2024-04-09"),
        },
      ];

      const filtered = input.source
        ? mockProducts.filter((p) => p.source === input.source)
        : mockProducts;

      return {
        products: filtered.slice(input.offset, input.offset + input.limit),
        total: filtered.length,
      };
    }),

  // Create fulfillment order from imported product
  createFulfillmentOrder: protectedProcedure
    .input(
      z.object({
        importedProductId: z.number(),
        quantity: z.number().min(1),
        shippingAddress: z.string(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (ctx.user?.role !== "super_admin" && ctx.user?.role !== "management_admin") {
        throw new Error("Unauthorized");
      }
      assertMockDemoEnabled("Marketplace fulfillment orders");

      // Mock fulfillment order creation.
      const fulfillmentOrder = {
        id: Math.floor(Math.random() * 10000),
        importedProductId: input.importedProductId,
        quantity: input.quantity,
        shippingAddress: input.shippingAddress,
        status: "pending",
        createdAt: new Date(),
        estimatedDelivery: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      };

      return {
        success: true,
        fulfillmentOrder,
        message: "Fulfillment order created successfully",
      };
    }),

  // Get fulfillment orders
  getFulfillmentOrders: protectedProcedure
    .input(
      z.object({
        status: z.enum(["pending", "processing", "shipped", "delivered"]).optional(),
        limit: z.number().default(50),
      })
    )
    .query(async ({ input, ctx }) => {
      if (ctx.user?.role !== "super_admin" && ctx.user?.role !== "management_admin") {
        throw new Error("Unauthorized");
      }
      assertMockDemoEnabled("Marketplace fulfillment orders");

      // Mock fulfillment orders.
      const mockOrders = [
        {
          id: 1,
          productName: "Imported T-Shirt from Amazon",
          quantity: 25,
          status: "processing",
          shippingAddress: "123 Main St, New York, NY 10001",
          createdAt: new Date("2024-04-10"),
          estimatedDelivery: new Date("2024-04-17"),
        },
        {
          id: 2,
          productName: "Imported Hoodie from Walmart",
          quantity: 15,
          status: "pending",
          shippingAddress: "456 Oak Ave, Los Angeles, CA 90001",
          createdAt: new Date("2024-04-09"),
          estimatedDelivery: new Date("2024-04-16"),
        },
      ];

      const filtered = input.status
        ? mockOrders.filter((o) => o.status === input.status)
        : mockOrders;

      return {
        orders: filtered.slice(0, input.limit),
        total: filtered.length,
      };
    }),

  // Update fulfillment order status
  updateFulfillmentStatus: protectedProcedure
    .input(
      z.object({
        orderId: z.number(),
        status: z.enum(["pending", "processing", "shipped", "delivered"]),
        trackingNumber: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      if (ctx.user?.role !== "super_admin" && ctx.user?.role !== "management_admin") {
        throw new Error("Unauthorized");
      }
      assertMockDemoEnabled("Marketplace fulfillment orders");

      return {
        success: true,
        message: `Fulfillment order ${input.orderId} status updated to ${input.status}`,
        trackingNumber: input.trackingNumber,
      };
    }),

  // Get marketplace analytics
  getMarketplaceAnalytics: protectedProcedure.query(async ({ ctx }) => {
    if (ctx.user?.role !== "super_admin" && ctx.user?.role !== "management_admin") {
      throw new Error("Unauthorized");
    }
    assertMockDemoEnabled("Marketplace analytics");

    return {
      totalImported: 2,
      totalFulfilled: 1,
      pendingFulfillment: 1,
      averageMargin: 63,
      totalRevenue: 1249.75,
      topSource: "amazon",
      sourceBreakdown: {
        amazon: 1,
        walmart: 1,
        etsy: 0,
      },
    };
  }),
});

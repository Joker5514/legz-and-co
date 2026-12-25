import { router, publicProcedure } from "../_core/trpc";
import { z } from "zod";

/**
 * Marketplace mock procedures (import/fulfilment/analytics with fabricated
 * data) were deleted Dec 24, 2026 (PR packet P1 #7): no client code called
 * them. calculateMargin is real arithmetic, not mock data, so it stays.
 */
export const marketplaceRouter = router({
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
});

import { protectedProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { assertMockDemoEnabled } from "../mockGate";

export const spinnerRouter = router({
  getActiveWheel: protectedProcedure
    .query(async () => {
      assertMockDemoEnabled("Spinner mock");
      try {
        return {
          id: 1,
          name: "Lucky Spin",
          segments: [
            { id: 1, label: "Free Shipping", reward: "free_shipping", color: "#D4AF37" },
            { id: 2, label: "10% Off", reward: "discount_10", color: "#9B4D96" },
            { id: 3, label: "Free Design", reward: "free_design", color: "#000000" },
            { id: 4, label: "20% Off", reward: "discount_20", color: "#D4AF37" },
            { id: 5, label: "Loyalty Points", reward: "loyalty_100", color: "#9B4D96" },
            { id: 6, label: "Free Shirt", reward: "free_shirt", color: "#000000" },
          ],
          usesPerUser: 1,
          expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch spinner wheel",
        });
      }
    }),

  spin: protectedProcedure
    .input(z.object({
      wheelId: z.number(),
    }))
    .mutation(async ({ input, ctx }) => {
      assertMockDemoEnabled("Spinner mock");
      try {
        const segments = 6;
        const winningSegment = Math.floor(Math.random() * segments);
        const rewards = ["free_shipping", "discount_10", "free_design", "discount_20", "loyalty_100", "free_shirt"];

        return {
          success: true,
          winningSegment,
          reward: rewards[winningSegment],
          message: "Congratulations! You won a reward!",
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to process spin",
        });
      }
    }),
});

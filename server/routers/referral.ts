import { protectedProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { nanoid } from "nanoid";
import { assertMockDemoEnabled } from "../mockGate";

export const referralRouter = router({
  generateReferralCode: protectedProcedure
    .mutation(async ({ ctx }) => {
      assertMockDemoEnabled("Referral mock");
      try {
        const code = `PRESS-${nanoid(8).toUpperCase()}`;
        return {
          code,
          url: `${process.env.VITE_FRONTEND_URL || "https://royal-press.local"}/ref/${code}`,
          createdAt: new Date(),
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to generate referral code",
        });
      }
    }),

  getReferralStats: protectedProcedure
    .query(async ({ ctx }) => {
      assertMockDemoEnabled("Referral mock");
      try {
        return {
          totalReferrals: 5,
          successfulReferrals: 3,
          totalEarnings: 75.00,
          pendingEarnings: 25.00,
          tier: "silver",
          nextTierAt: 10,
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch referral stats",
        });
      }
    }),

  validateReferralCode: protectedProcedure
    .input(z.object({
      code: z.string(),
    }))
    .query(async ({ input }) => {
      assertMockDemoEnabled("Referral mock");
      try {
        const isValid = /^PRESS-[A-Z0-9]{8}$/.test(input.code);
        return {
          valid: isValid,
          discount: isValid ? 10 : 0,
          message: isValid ? "Valid referral code!" : "Invalid referral code",
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to validate referral code",
        });
      }
    }),
});

import { adminProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { assertMockDemoEnabled } from "../mockGate";

export const marketingRouter = router({
  createCampaign: adminProcedure
    .input(z.object({
      name: z.string(),
      description: z.string(),
      budget: z.number().positive(),
      platforms: z.array(z.enum(["facebook", "instagram", "tiktok", "twitter"])),
      targetAudience: z.string(),
    }))
    .mutation(async ({ input }) => {
      assertMockDemoEnabled("Marketing mock");
      try {
        return {
          campaignId: Math.floor(Math.random() * 100000),
          name: input.name,
          status: "pending_approval",
          createdAt: new Date(),
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to create campaign",
        });
      }
    }),

  listCampaigns: adminProcedure
    .input(z.object({
      status: z.enum(["pending_approval", "active", "paused", "completed"]).optional(),
      limit: z.number().default(50),
      offset: z.number().default(0),
    }))
    .query(async ({ input }) => {
      assertMockDemoEnabled("Marketing mock");
      try {
        return {
          campaigns: [],
          total: 0,
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch campaigns",
        });
      }
    }),

  approveCampaign: adminProcedure
    .input(z.object({
      campaignId: z.number(),
    }))
    .mutation(async ({ input }) => {
      assertMockDemoEnabled("Marketing mock");
      try {
        return {
          success: true,
          campaignId: input.campaignId,
          newStatus: "active",
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to approve campaign",
        });
      }
    }),

  monitorKeywords: adminProcedure
    .input(z.object({
      keywords: z.array(z.string()),
      platforms: z.array(z.string()),
    }))
    .query(async ({ input }) => {
      assertMockDemoEnabled("Marketing mock");
      try {
        return {
          keywords: input.keywords,
          mentions: [],
          sentiment: "neutral",
          lastUpdated: new Date(),
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to monitor keywords",
        });
      }
    }),

  getCampaignMetrics: adminProcedure
    .input(z.object({
      campaignId: z.number(),
    }))
    .query(async ({ input }) => {
      assertMockDemoEnabled("Marketing mock");
      try {
        return {
          campaignId: input.campaignId,
          impressions: 50000,
          clicks: 2500,
          conversions: 125,
          roi: 3.5,
          spend: 500,
          revenue: 1750,
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch metrics",
        });
      }
    }),
});

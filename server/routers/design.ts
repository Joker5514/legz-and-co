import { protectedProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { assertMockDemoEnabled } from "../mockGate";

export const designRouter = router({
  generateDesign: protectedProcedure
    .input(z.object({
      prompt: z.string(),
      shirtColor: z.string().default("white"),
      style: z.enum(["minimalist", "artistic", "vintage", "modern"]).default("modern"),
    }))
    .mutation(async ({ input, ctx }) => {
      assertMockDemoEnabled("Legacy design mock");
      try {
        // Mock only; real generation lives in designGenerationRouter.
        return {
          designId: Math.floor(Math.random() * 100000),
          imageUrl: "https://via.placeholder.com/500x500?text=AI+Generated+Design",
          prompt: input.prompt,
          shirtColor: input.shirtColor,
          style: input.style,
          createdAt: new Date(),
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to generate design",
        });
      }
    }),

  saveDesign: protectedProcedure
    .input(z.object({
      designId: z.string(),
      name: z.string(),
      imageUrl: z.string(),
      metadata: z.object({}).optional(),
    }))
    .mutation(async ({ input, ctx }) => {
      assertMockDemoEnabled("Legacy design mock");
      try {
        return {
          success: true,
          designId: input.designId,
          name: input.name,
          savedAt: new Date(),
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to save design",
        });
      }
    }),

  getSavedDesigns: protectedProcedure
    .query(async ({ ctx }) => {
      assertMockDemoEnabled("Legacy design mock");
      try {
        return {
          designs: [],
          total: 0,
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to fetch designs",
        });
      }
    }),

  deleteDesign: protectedProcedure
    .input(z.object({
      designId: z.string(),
    }))
    .mutation(async ({ input, ctx }) => {
      assertMockDemoEnabled("Legacy design mock");
      try {
        return {
          success: true,
          designId: input.designId,
        };
      } catch (error) {
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to delete design",
        });
      }
    }),
});

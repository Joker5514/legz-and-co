import { router, protectedProcedure } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { invokeLLM } from "../_core/llm";
import { generateImage, imageGenerationConfigured } from "../_core/imageGeneration";
import { assertAiBudget, assertImageDailyBudget } from "../rateLimit";
import { safeError } from "../logRedact";

// Simple per-user daily cap on AI generation (cost exposure fix).
// In-memory: resets on restart / per instance. Move to DB/Redis before scale.
// M2: an invalid env value (unset, empty, NaN, negative) falls back to 20 instead of
// removing the cap. "0" is a deliberate value that switches AI generation off.
export function parseDailyLimit(raw: string | undefined, fallback = 20): number {
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
}
const DAILY_AI_LIMIT = parseDailyLimit(process.env.AI_DAILY_LIMIT_PER_USER);
const usage = new Map<string, number>();
function checkAiQuota(userId: number, cost = 1) {
  const day = new Date().toISOString().slice(0, 10);
  // Evict previous days so the map can't grow without bound.
  usage.forEach((_v, k) => { if (!k.endsWith(":" + day)) usage.delete(k); });
  const key = `${userId}:${day}`;
  const used = usage.get(key) ?? 0;
  if (used + cost > DAILY_AI_LIMIT) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Daily AI design limit reached" });
  }
  usage.set(key, used + cost);
}

/**
 * Design Generation Router
 * Generates custom shirt designs using AI image generation
 */
export const designGenerationRouter = router({
  /** Is AI image generation actually connected? (honest demo state in UI) */
  status: protectedProcedure.query(() => ({
    // NVIDIA free key, Gemini, or legacy Forge — presence only, never values.
    configured: imageGenerationConfigured(),
    dailyLimit: DAILY_AI_LIMIT,
  })),

  /**
   * Generate a custom shirt design based on a text prompt
   */
  generateDesign: protectedProcedure
    .input(
      z.object({
        prompt: z.string().min(1).max(1000).describe("Description of the design to generate"),
        style: z.string().optional().describe("Design style (e.g., 'minimalist', 'bold', 'vintage', 'modern')"),
        colorScheme: z.string().optional().describe("Color scheme (e.g., 'monochrome', 'vibrant', 'pastel')"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      checkAiQuota(ctx.user.id);
      assertAiBudget(1);
      if (imageGenerationConfigured()) assertImageDailyBudget(1);
      try {
        // Enhance the prompt with design context
        const enhancedPrompt = `Create a custom t-shirt design with the following specifications:
- Design: ${input.prompt}
- Style: ${input.style || "modern"}
- Color Scheme: ${input.colorScheme || "vibrant"}
- Format: The design should be centered on a white/light background, suitable for screen printing
- Dimensions: Square format (1:1 aspect ratio)
- Quality: High quality, professional design
- No text or watermarks`;

        // Generate the image
        const result = await generateImage({
          prompt: enhancedPrompt,
        });

        return {
          success: true,
          designUrl: result.url,
          provider: result.provider ?? null,
          prompt: input.prompt,
          style: input.style || "modern",
          colorScheme: input.colorScheme || "vibrant",
        };
      } catch (error) {
        console.error("Design generation error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to generate design. Please try again.",
        });
      }
    }),

  /**
   * Generate multiple design variations
   */
  generateDesignVariations: protectedProcedure
    .input(
      z.object({
        prompt: z.string().min(1).max(1000).describe("Base description for the design"),
        // Integer only: the quota is charged per generated variation.
        count: z.number().int().min(1).max(4).default(3).describe("Number of variations to generate (1-4)"),
        style: z.string().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      checkAiQuota(ctx.user.id, input.count);
      assertAiBudget(input.count);
      if (imageGenerationConfigured()) assertImageDailyBudget(input.count);
      try {
        const variations = [];

        for (let i = 0; i < input.count; i++) {
          const styleVariations = [
            "minimalist",
            "bold and vibrant",
            "vintage",
            "modern geometric",
            "artistic watercolor",
          ];
          const style = input.style || styleVariations[i % styleVariations.length];

          const enhancedPrompt = `Create a unique t-shirt design variation:
- Base Concept: ${input.prompt}
- Style: ${style}
- Variation ${i + 1} of ${input.count}
- Format: Centered design on white background, suitable for screen printing
- Dimensions: Square format (1:1 aspect ratio)
- Quality: High quality, professional design`;

          const result = await generateImage({
            prompt: enhancedPrompt,
          });

          variations.push({
            id: i + 1,
            designUrl: result.url,
            provider: result.provider ?? null,
            style,
            prompt: input.prompt,
          });
        }

        return {
          success: true,
          variations,
          count: variations.length,
        };
      } catch (error) {
        console.error("Design variations generation error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to generate design variations. Please try again.",
        });
      }
    }),

  /**
   * Get design suggestions based on product and preferences
   */
  getDesignSuggestions: protectedProcedure
    .input(
      z.object({
        productType: z.string().max(100).describe("Type of product (e.g., 't-shirt', 'hoodie', 'sweatshirt')"),
        occasion: z.string().max(100).optional().describe("Occasion for the design (e.g., 'casual', 'professional', 'party')"),
        audience: z.string().max(100).optional().describe("Target audience (e.g., 'men', 'women', 'unisex', 'kids')"),
      })
    )
    .query(async ({ input, ctx }) => {
      // M2: suggestions call the LLM too, so they count against the daily cap.
      checkAiQuota(ctx.user.id);
      assertAiBudget(1);
      try {
        // Use LLM to generate design suggestions
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `You are a creative design consultant for custom apparel. 
Generate 5 unique design suggestions that would work well for the specified product and context.
Format your response as a JSON array with objects containing: name, description, style, colorScheme, and prompt.`,
            },
            {
              role: "user",
              content: `Generate design suggestions for:
- Product: ${input.productType}
- Occasion: ${input.occasion || "general"}
- Audience: ${input.audience || "unisex"}

Please provide 5 creative, unique design suggestions that would appeal to this audience and occasion.`,
            },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "design_suggestions",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  suggestions: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        name: { type: "string" },
                        description: { type: "string" },
                        style: { type: "string" },
                        colorScheme: { type: "string" },
                        prompt: { type: "string" },
                      },
                      required: ["name", "description", "style", "colorScheme", "prompt"],
                      additionalProperties: false,
                    },
                  },
                },
                required: ["suggestions"],
                additionalProperties: false,
              },
            },
          },
        });

        const content = response.choices?.[0]?.message?.content;
        const responseText = typeof content === "string" ? content : "{}";
        const parsed = JSON.parse(responseText);

        return {
          suggestions: parsed.suggestions || [],
          count: (parsed.suggestions || []).length,
          productType: input.productType,
          occasion: input.occasion || "general",
          audience: input.audience || "unisex",
        };
      } catch (error) {
        console.error("Design suggestions error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to get design suggestions. Please try again.",
        });
      }
    }),

  /**
   * Refine an existing design with modifications
   */
  refineDesign: protectedProcedure
    .input(
      z.object({
        originalPrompt: z.string().min(1).max(1000).describe("Original design prompt"),
        modifications: z.string().max(1000).describe("Modifications to make to the design"),
        originalImageUrl: z.string().max(2000).optional().describe("URL of the original design image"),
      })
    )
    .mutation(async ({ input, ctx }) => {
      checkAiQuota(ctx.user.id);
      assertAiBudget(1);
      if (imageGenerationConfigured()) assertImageDailyBudget(1);
      try {
        const refinedPrompt = `Refine this t-shirt design:
- Original Design: ${input.originalPrompt}
- Modifications: ${input.modifications}
- Format: Centered design on white background, suitable for screen printing
- Dimensions: Square format (1:1 aspect ratio)
- Quality: High quality, professional design`;

        const result = await generateImage({
          prompt: refinedPrompt,
          ...(input.originalImageUrl && {
            originalImages: [
              {
                url: input.originalImageUrl,
                mimeType: "image/jpeg",
              },
            ],
          }),
        });

        return {
          success: true,
          refinedDesignUrl: result.url,
          provider: result.provider ?? null,
          originalPrompt: input.originalPrompt,
          modifications: input.modifications,
        };
      } catch (error) {
        console.error("Design refinement error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to refine design. Please try again.",
        });
      }
    }),
});

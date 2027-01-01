import { protectedProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { invokeLLM } from "../_core/llm";
import { getProducts, getProductById } from "../db";
import { assertAiBudget, assertAiRateLimit, positiveIntEnv } from "../rateLimit";
import { safeError } from "../logRedact";

/** Every assistant procedure calls the LLM: burst-limit per user and
 *  charge the shared daily AI budget (audit High). */
function guardAi(userId: number) {
  assertAiRateLimit("assistant", userId, positiveIntEnv("AI_ASSISTANT_PER_MINUTE", 20));
  assertAiBudget(1);
}

/**
 * AI Shopping Assistant Router
 * Provides product recommendations and shopping assistance using LLM
 */
export const assistantRouter = router({
  /**
   * Chat with the AI assistant for product recommendations
   */
  chat: protectedProcedure
    .input(
      z.object({
        message: z.string().min(1).max(1000),
        conversationHistory: z.array(
          z.object({
            role: z.enum(["user", "assistant"]),
            content: z.string().max(2000),
          })
        ).max(20).optional(),
        userId: z.number().optional(),
      })
    )
    .mutation(async ({ input, ctx }) => {
      guardAi(ctx.user.id);
      try {
        // Get products for context
        const products = await getProducts(50, 0);

        // Build product context for the LLM
        const productContext = (Array.isArray(products) ? products : [])
          .map(
            (p: any) =>
              `- ${p.name} ($${p.basePrice}): ${p.description || "No description"}`
          )
          .join("\n");

        // Build conversation history
        const messages: Array<{ role: "system" | "user" | "assistant"; content: string }> = [
          {
            role: "system",
            content: `You are a helpful shopping assistant for Legz and Co, a custom apparel e-commerce platform. 
You help customers find the perfect products, answer questions about customization, and provide personalized recommendations.
You are knowledgeable about all our products and can suggest items based on customer preferences.

Available products:
${productContext}

Be friendly, helpful, and concise. If asked about products not in our catalog, politely let them know we don't carry that item but suggest alternatives.
Always encourage customers to explore our customization options for a unique look.`,
          },
        ];

        // Add conversation history if provided
        if (input.conversationHistory && input.conversationHistory.length > 0) {
          messages.push(
            ...input.conversationHistory.slice(-20).map((msg) => ({
              role: msg.role as "user" | "assistant",
              content: msg.content,
            }))
          );
        }

        // Add current user message
        messages.push({
          role: "user",
          content: input.message,
        });

        // Get response from LLM
        const response = await invokeLLM({
          messages,
        });

        const assistantMessage =
          response.choices?.[0]?.message?.content || "I'm having trouble responding. Please try again.";

        return {
          message: assistantMessage,
          role: "assistant",
        };
      } catch (error) {
        console.error("Assistant chat error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to get assistant response",
        });
      }
    }),

  /**
   * Get product recommendations based on user preferences
   */
  getRecommendations: protectedProcedure
    .input(
      z.object({
        preferences: z.string().describe("User preferences (e.g., 'casual wear, blue colors, comfortable')"),
        limit: z.number().min(1).max(20).default(5),
      })
    )
    .query(async ({ input, ctx }) => {
      guardAi(ctx.user.id);
      try {
        // Get all products
        const allProducts = await getProducts(100, 0);

        // Build product list for LLM
        const productList = (Array.isArray(allProducts) ? allProducts : [])
          .map(
            (p: any, idx: number) =>
              `${idx + 1}. ${p.name} - $${p.basePrice} - ${p.description || "Custom apparel"}`
          )
          .join("\n");

        // Use LLM to select recommendations
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `You are a fashion recommendation expert for Legz and Co, a custom apparel store.
Based on customer preferences, recommend the best products from our catalog.
Return ONLY a JSON array of product names that match the preferences, in order of relevance.
Example format: ["Product Name 1", "Product Name 2"]`,
            },
            {
              role: "user",
              content: `Customer preferences: ${input.preferences}

Our products:
${productList}

Please recommend ${input.limit} products that best match these preferences.`,
            },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "recommendations",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  products: {
                    type: "array",
                    items: { type: "string" },
                    description: "List of recommended product names",
                  },
                },
                required: ["products"],
                additionalProperties: false,
              },
            },
          },
        });

        const content = response.choices?.[0]?.message?.content;
        const responseText = typeof content === 'string' ? content : "[]";
        const parsed = JSON.parse(responseText);
        const recommendedNames = parsed.products || [];

        // Find matching products
        const recommendations = (Array.isArray(allProducts) ? allProducts : [])
          .filter((p: any) => recommendedNames.includes(p.name))
          .slice(0, input.limit);

        return {
          recommendations,
          count: recommendations.length,
        };
      } catch (error) {
        console.error("Recommendations error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to get recommendations",
        });
      }
    }),

  /**
   * Get styling tips for a specific product
   */
  getStylingTips: protectedProcedure
    .input(
      z.object({
        productId: z.number(),
      })
    )
    .query(async ({ input, ctx }) => {
      guardAi(ctx.user.id);
      try {
        const productResult = await getProductById(input.productId);
        const product = Array.isArray(productResult) ? productResult[0] : null;

        if (!product) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Product not found",
          });
        }

        // Get styling tips from LLM
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `You are a fashion styling expert for Legz and Co custom apparel.
Provide helpful, creative styling tips for customers to make the most of their purchases.
Include suggestions for customization, pairing with other items, and occasions to wear the item.
Be enthusiastic and encouraging!`,
            },
            {
              role: "user",
              content: `Please provide 5 styling tips for this product:
Product: ${product.name}
Description: ${product.description || "Custom apparel"}
Category: ${product.category || "General"}

Format your response as a numbered list with practical, creative suggestions.`,
            },
          ],
        });

        const tipsContent = response.choices?.[0]?.message?.content;
        const tips = typeof tipsContent === 'string' ? tipsContent : "No styling tips available";

        return {
          productId: input.productId,
          productName: (product as any).name,
          tips,
        };
      } catch (error) {
        console.error("Styling tips error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to get styling tips",
        });
      }
    }),

  /**
   * Get customization suggestions for a product
   */
  getCustomizationSuggestions: protectedProcedure
    .input(
      z.object({
        productId: z.number(),
        style: z.string().optional().describe("Desired style (e.g., 'minimalist', 'bold', 'vintage')"),
      })
    )
    .query(async ({ input, ctx }) => {
      guardAi(ctx.user.id);
      try {
        const productResult = await getProductById(input.productId);
        const product = Array.isArray(productResult) ? productResult[0] : null;

        if (!product) {
          throw new TRPCError({
            code: "NOT_FOUND",
            message: "Product not found",
          });
        }

        // Get customization suggestions from LLM
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `You are a creative design consultant for Legz and Co custom apparel.
Help customers customize their products with specific design suggestions.
Consider colors, text, graphics, and overall aesthetic.
Provide practical, actionable suggestions they can implement.`,
            },
            {
              role: "user",
              content: `Suggest creative customization ideas for:
Product: ${product.name}
${input.style ? `Desired Style: ${input.style}` : ""}

Please provide:
1. Color palette suggestions (3-4 colors)
2. Text/graphic ideas
3. Overall design concept
4. Customization tips for maximum impact`,
            },
          ],
        });

        const suggestionsContent = response.choices?.[0]?.message?.content;
        const suggestions = typeof suggestionsContent === 'string' ? suggestionsContent : "No suggestions available";

        return {
          productId: input.productId,
          productName: (product as any).name,
          suggestions,
        };
      } catch (error) {
        console.error("Customization suggestions error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to get customization suggestions",
        });
      }
    }),

  /**
   * Answer general questions about Legz and Co and products
   */
  askQuestion: protectedProcedure
    .input(
      z.object({
        question: z.string().min(1).max(500),
      })
    )
    .query(async ({ input, ctx }) => {
      guardAi(ctx.user.id);
      try {
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: `You are a helpful customer service representative for Legz and Co, a custom apparel e-commerce platform.
Answer questions about products, customization, shipping, returns, and general shopping inquiries.
Be friendly, professional, and concise.
If you don't know the answer, suggest contacting our support team.`,
            },
            {
              role: "user",
              content: input.question,
            },
          ],
        });

        const answerContent = response.choices?.[0]?.message?.content;
        const answer = typeof answerContent === 'string' ? answerContent : "I'm not sure how to answer that question.";

        return {
          question: input.question,
          answer,
        };
      } catch (error) {
        console.error("Question answering error:", safeError(error));
        throw new TRPCError({
          code: "INTERNAL_SERVER_ERROR",
          message: "Failed to answer question",
        });
      }
    }),
});

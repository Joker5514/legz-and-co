/**
 * Plugin router — the ONLY place core HTTP surface touches plugins.
 * Status/mode changes are admin-only. Adapter calls fail explicitly
 * (PRECONDITION_FAILED) while a plugin is OFF, unconfigured, or still a
 * contract stub; they never fake success. Core storefront/cart/checkout/
 * orders/Square routes do not import this file's adapters.
 */
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import {
  DESIGN_PLACEMENTS,
  DESIGN_SIZES,
  DESIGN_STYLES,
  PLUGIN_IDS,
  PLUGIN_MODES,
  buildSaveDesignToCart,
  type DesignPreviewResult,
} from "@shared/plugins";
import { assertPluginUsable, getPluginModes, getPluginStatus, publicModuleVisibility, redactPluginStatusForRole, setPluginMode } from "../plugins/registry";
import { assertAiRateLimit, rateLimited, positiveIntEnv } from "../rateLimit";
import { generateTryOn, tryOnAiConfigured } from "../plugins/tryOn";
import { TRYON_SIZES } from "@shared/tryOn";
import type { PluginId, PluginMode } from "@shared/plugins";
import { createPost, deletePost, getPublicPost, listAdminPosts, listPublicPosts, updatePost } from "../plugins/blog";
import {
  createAiCallsStub,
  createCustomerServiceStub,
  createDesignStudioStub,
  createOutreachStub,
  createSupplierStub,
} from "../plugins/adapters";
import { addCartItem, getOrCreateCart, getOrCreateCustomer, priceItems } from "../db";
import { formatCents } from "../pricing";
import { getCheckoutSettings } from "../storefront";

const designRequestSchema = z.object({
  prompt: z.string().trim().min(1).max(500),
  exactText: z.string().trim().min(1).max(120),
  style: z.enum(DESIGN_STYLES),
  size: z.enum(DESIGN_SIZES),
  shirtColor: z.string().trim().min(1).max(40),
  placement: z.enum(DESIGN_PLACEMENTS),
});

/**
 * Customer design surfaces require the module AUTO (customer-visible)
 * and provider-configured. DRAFT is admin preview only; OFF must block
 * saveToCart exactly like generate (audit High: saveToCart bypassed
 * the module switch entirely).
 */
export function assertDesignStudioCustomerUsable(
  modes: Record<PluginId, PluginMode>,
  env: NodeJS.ProcessEnv = process.env,
): void {
  assertPluginUsable("design_studio", modes, env);
  if (modes.design_studio !== "AUTO") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Design Studio is not switched on for customers yet.",
    });
  }
}

/** Preview artwork must be a public https URL, never an internal host. */
export function isSafePreviewUrl(value: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "https:") return false;
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) return false;
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
  if (host === "::1" || host.startsWith("[")) return false;
  return true;
}

const designPreviewSchema = z.object({
  imageUrl: z.string().url(),
  transparentPngUrl: z.string().url(),
  spellingReadback: z.string().max(500),
  qaStatus: z.enum(["pending", "pass", "fail"]),
  provider: z.string().trim().min(1).max(60),
});

export const pluginsRouter = router({
  /** Admin-only health/status. Presence booleans only, never secret values. */
  status: adminProcedure.query(async ({ ctx }) => ({
    plugins: redactPluginStatusForRole(await getPluginStatus(), ctx.user.role),
    coreRunsWithPluginsOff: true,
  })),

  /** Public: which customer surfaces are visible (AUTO+configured only). */
  publicModules: publicProcedure.query(async () => ({
    modules: publicModuleVisibility(await getPluginModes()),
  })),

  blog: router({
    list: publicProcedure.query(async () => listPublicPosts()),
    get: publicProcedure.input(z.object({ slug: z.string().trim().min(1).max(191) }))
      .query(async ({ input }) => getPublicPost(input.slug)),
    adminList: adminProcedure.query(async () => ({ posts: await listAdminPosts() })),
    create: adminProcedure.input(z.object({
      title: z.string().trim().min(1).max(255),
      excerpt: z.string().trim().max(500).optional(),
      body: z.string().trim().min(1).max(50000),
      status: z.enum(["draft", "published"]).default("draft"),
    })).mutation(async ({ ctx, input }) => createPost(input, ctx.user.id)),
    update: adminProcedure.input(z.object({
      id: z.number().int().positive(),
      title: z.string().trim().min(1).max(255),
      excerpt: z.string().trim().max(500).optional(),
      body: z.string().trim().min(1).max(50000),
      status: z.enum(["draft", "published"]),
    })).mutation(async ({ input }) => updatePost(input)),
    delete: adminProcedure.input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ input }) => deletePost(input.id)),
  }),

  setMode: adminProcedure
    .input(z.object({ id: z.enum(PLUGIN_IDS), mode: z.enum(PLUGIN_MODES) }))
    .mutation(async ({ ctx, input }) => {
      if (input.mode === "AUTO" && ctx.user.role !== "super_admin") throw new TRPCError({ code: "FORBIDDEN", message: "Only the Developer login can set a module to AUTO. Owner can use OFF or DRAFT." });
      return { plugins: redactPluginStatusForRole(await setPluginMode(input.id, input.mode), ctx.user.role) };
    }),

  customerService: router({
    /** Pure policy plan (draft / auto-FAQ / human handoff) for an inbound message. */
    plan: adminProcedure
      .input(z.object({ message: z.string().trim().min(1).max(4000) }))
      .query(async ({ input }) => {
        const modes = await getPluginModes();
        return createCustomerServiceStub().planInbound(modes.customer_service, input.message);
      }),
    draftReply: adminProcedure
      .input(z.object({ message: z.string().trim().min(1).max(4000), ticketId: z.number().int().positive().optional() }))
      .mutation(async ({ input }) =>
        createCustomerServiceStub().draftReply(await getPluginModes(), input),
      ),
  }),

  suppliers: router({
    /** Static sourcing records, labelled estimates — not live prices. */
    providers: adminProcedure.query(async () => ({
      providers: createSupplierStub().providerRecords(),
      livePrices: false,
    })),
    cogs: adminProcedure
      .input(
        z.object({
          blankCents: z.number().int().min(0),
          printCents: z.number().int().min(0),
          packagingCents: z.number().int().min(0),
          feesCents: z.number().int().min(0),
          retailCents: z.number().int().min(0),
        }),
      )
      .query(async ({ input }) => createSupplierStub().calculateCogs(input)),
    searchCatalog: adminProcedure
      .input(z.object({ kind: z.enum(["blank", "dtf"]), search: z.string().trim().max(200) }))
      .query(async ({ input }) =>
        createSupplierStub().searchCatalog(await getPluginModes(), input),
      ),
  }),

  designStudio: router({
    /**
     * Public availability for the studio page banner. Presence booleans
     * only. The provider adapter is still a contract stub, so generation
     * is unavailable until a real adapter lands AND the plugin is
     * switched on with provider env present — never claim otherwise.
     */
    status: publicProcedure.query(async () => {
      const studio = (await getPluginStatus()).find((p) => p.id === "design_studio");
      return {
        available: false,
        effective: studio?.effective ?? "off",
        reason:
          studio?.effective === "ready"
            ? "Design generation provider is not connected yet."
            : "Design generation isn't switched on yet.",
      };
    }),

    /**
     * Generate a preview via the provider adapter. While the plugin is OFF /
     * unconfigured / stubbed this throws PRECONDITION_FAILED and the UI shows
     * an honest not-configured state — never a fake preview.
     */
    generate: protectedProcedure
      .input(designRequestSchema)
      .mutation(async ({ input }) =>
        createDesignStudioStub().generatePreview(await getPluginModes(), input),
      ),

    /**
     * Save a QA-passed design to the customer's cart, preserving all
     * personalization in customizationData. The spelling QA gate runs
     * server-side before anything touches the cart.
     */
    saveToCart: protectedProcedure
      .input(
        z.object({
          productId: z.number().int().positive(),
          variantId: z.number().int().positive().optional(),
          quantity: z.number().int().min(1).max(99).default(1),
          request: designRequestSchema,
          preview: designPreviewSchema,
          personalization: z.record(z.string(), z.string().max(200)).optional(),
        }),
      )
      .mutation(async ({ ctx, input }) => {
        assertDesignStudioCustomerUsable(await getPluginModes());
        assertAiRateLimit("design-save", ctx.user.id, 30);
        if (!isSafePreviewUrl(input.preview.imageUrl) || !isSafePreviewUrl(input.preview.transparentPngUrl)) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Design preview artwork must be a public https URL.",
          });
        }
        // Server QA: the client's qaStatus claim is ignored; the gate
        // recomputes pass/fail from exactText vs spelling read-back
        // inside buildSaveDesignToCart before anything touches the cart.
        let line;
        try {
          line = buildSaveDesignToCart({
            productId: input.productId,
            variantId: input.variantId,
            quantity: input.quantity,
            request: input.request,
            preview: input.preview as DesignPreviewResult,
            personalization: input.personalization,
          });
        } catch (e) {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: e instanceof Error ? e.message : "Design blocked by spelling QA gate.",
          });
        }
        const customer = await getOrCreateCustomer(ctx.user.id);
        if (!customer) throw new Error("Failed to create customer");
        const cart = await getOrCreateCart(customer.id);
        if (!cart) throw new Error("Failed to create cart");
        // Same server pricing/validation as core cart.addItem: variant and
        // personalization are checked, name add-on priced from settings.
        const settings = await getCheckoutSettings();
        const [priced] = await priceItems(
          [{
            productId: line.productId,
            variantId: line.variantId,
            quantity: line.quantity,
            customizationData: line.customizationData,
          }],
          settings,
        );
        await addCartItem(
          cart.id,
          line.productId,
          line.quantity,
          formatCents(priced.unitCents),
          line.variantId,
          line.customizationData,
        );
        return { success: true, customizationData: line.customizationData };
      }),
  }),

  aiCalls: router({
    handleEvent: adminProcedure
      .input(
        z.object({
          type: z.enum([
            "call_started",
            "recording_announced",
            "faq_answered",
            "order_status_given",
            "sms_payment_link_sent",
            "warm_transfer_requested",
            "voicemail_left",
            "call_ended",
          ]),
          callId: z.string().trim().min(1).max(120),
          providerCallRef: z.string().trim().max(200).optional(),
          at: z.string().trim().min(1).max(64),
        }),
      )
      .mutation(async ({ input }) =>
        createAiCallsStub().handleCallEvent(await getPluginModes(), input),
      ),
  }),

  virtualTryOn: router({
    /** Public availability + honest mode. Presence booleans only. */
    status: publicProcedure.query(async () => {
      const modes = await getPluginModes();
      return {
        mode: modes.virtual_try_on,
        customerVisible: modes.virtual_try_on === "AUTO",
        aiConfigured: tryOnAiConfigured(),
        previewKind: tryOnAiConfigured() ? ("ai" as const) : ("demo-composite" as const),
      };
    }),
    /**
     * Generate a try-on preview. Auth required (same as AI design),
     * per-user daily cap, module toggle enforced server-side. Demo mode
     * returns no server image — the client composites locally and the
     * customer's photo never leaves their browser.
     */
    generate: protectedProcedure
      .input(z.object({
        garmentName: z.string().trim().min(1).max(200),
        garmentImageUrl: z.string().trim().min(1).max(2000),
        size: z.enum(TRYON_SIZES),
        color: z.string().trim().max(60).optional(),
        consent: z.boolean(),
        person: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("upload"), mimeType: z.string().max(60), base64: z.string().max(7_000_000) }),
          z.object({ kind: z.literal("stock"), poseId: z.string().max(60) }),
        ]),
      }))
      .mutation(async ({ ctx, input }) => {
        // Garment must be a store product image or a public https URL.
        if (!input.garmentImageUrl.startsWith("/products/") && !isSafePreviewUrl(input.garmentImageUrl)) {
          throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a garment from the shop first." });
        }
        assertAiRateLimit("try-on", ctx.user.id, 10);
        if (rateLimited(`try-on-daily:${ctx.user.id}`, positiveIntEnv("TRYON_DAILY_LIMIT_PER_USER", 20), 24 * 60 * 60 * 1000)) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Daily try-on limit reached — try again tomorrow." });
        }
        return generateTryOn(await getPluginModes(), ctx.user.role, input);
      }),
  }),

  outreach: router({
    createDraft: adminProcedure
      .input(
        z.object({
          channel: z.enum(["facebook", "instagram", "tiktok", "x", "email", "sms"]),
          body: z.string().trim().min(1).max(4000),
          mediaUrl: z.string().url().optional(),
        }),
      )
      .mutation(async ({ input }) =>
        createOutreachStub().createDraft(await getPluginModes(), { ...input, approval: "pending" }),
      ),
  }),
});

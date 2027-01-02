import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { adminProcedure, developerProcedure, router } from "../_core/trpc";
import {
  cancelPosTerminal,
  confirmTapPayment,
  createPosSale,
  posMethodStatuses,
  posSaleStatus,
} from "../pos";
import { isPaymentsPaused } from "../payments";
import { resolvePaymentMode } from "../pricing";
import { createTerminalDeviceCode, listTerminalDevices } from "../squareTerminal";

/**
 * Owner in-person POS (/owner/sell).
 * Sell = owner (management_admin) + developer (super_admin) via
 * adminProcedure (permission pos.sell). Device pairing/listing is
 * developer-only (pos.devices): it touches Square hardware config.
 * No Square secret is ever returned; tapToPayConfig returns status only.
 */
const lineInput = z
  .object({
    productId: z.number().int().positive().optional(),
    variantId: z.number().int().positive().optional(),
    customName: z.string().trim().min(1).max(255).optional(),
    customUnitCents: z.number().int().positive().max(1_000_000).optional(),
    quantity: z.number().int().min(1).max(999),
  })
  .strict()
  .refine((l) => !!l.productId || (!!l.customName && !!l.customUnitCents), {
    message: "Each line needs a product or a custom name + amount",
  });

export const posRouter = router({
  /** Method availability + honest mode, for the sell screen. */
  status: adminProcedure.query(async () => {
    const paused = await isPaymentsPaused();
    const { mode, methods, terminalDeviceConfigured } = posMethodStatuses(process.env, paused);
    return {
      mode,
      paymentsPaused: paused,
      methods,
      terminalDeviceConfigured,
      squareEnvironment:
        (process.env.SQUARE_ENVIRONMENT ?? "").trim().toLowerCase() === "production"
          ? ("production" as const)
          : ("sandbox" as const),
      // In-person Square fee, shown to the owner before they sell.
      inPersonFeeNote: "Square in-person fee: 2.6% + 15¢ per tap/insert (check your Square pricing).",
    };
  }),

  createSale: adminProcedure
    .input(
      z
        .object({
          lines: z.array(lineInput).min(1).max(100),
          method: z.enum(["tap_to_pay", "terminal", "payment_link", "cash"]),
          walkInName: z.string().trim().max(255).optional(),
          contactEmail: z.string().trim().email().max(320).optional(),
        })
        .strict(),
    )
    .mutation(async ({ input, ctx }) => createPosSale(ctx.user, input)),

  saleStatus: adminProcedure
    .input(z.object({ orderId: z.number().int().positive() }).strict())
    .query(async ({ input }) => posSaleStatus(input.orderId)),

  /** Native app reports a tap; server verifies with Square before paid. */
  confirmTapPayment: adminProcedure
    .input(
      z
        .object({
          orderId: z.number().int().positive(),
          paymentId: z.string().trim().min(1).max(255),
        })
        .strict(),
    )
    .mutation(async ({ input, ctx }) => confirmTapPayment(ctx.user, input)),

  cancelTerminal: adminProcedure
    .input(z.object({ orderId: z.number().int().positive() }).strict())
    .mutation(async ({ input, ctx }) => cancelPosTerminal(ctx.user, input.orderId)),

  /**
   * Tap to Pay authorization STATUS only — never a token. The native
   * Mobile Payments SDK needs a short-lived seller OAuth authorization;
   * minting/refreshing it is a documented TODO (docs/APP.md) because it
   * requires the seller's Square OAuth grant + Apple entitlement, which
   * do not exist yet. Returning the server access token to the app would
   * hand every phone the keys to the Square account.
   */
  tapToPayConfig: adminProcedure.query(async () => {
    const paused = await isPaymentsPaused();
    const mode = resolvePaymentMode(process.env, paused);
    return {
      serverReady: mode === "square",
      mode,
      paymentsPaused: paused,
      authorization: "not_configured" as const,
      reason:
        mode !== "square"
          ? "Square live payments are not connected yet (demo/paused), so Tap to Pay cannot take a real card."
          : "Native Tap to Pay authorization (seller OAuth + Apple entitlement) is not set up yet; see docs/APP.md. Use Terminal, payment link, or cash.",
    };
  }),

  /** Developer-only: pair a Square Terminal (device code) / list devices. */
  devices: router({
    createPairingCode: developerProcedure
      .input(z.object({ name: z.string().trim().max(100).optional() }).strict().optional())
      .mutation(async ({ input }) => {
        if (resolvePaymentMode(process.env, await isPaymentsPaused()) !== "square") {
          throw new TRPCError({
            code: "PRECONDITION_FAILED",
            message: "Square live payments are not connected yet; pairing needs the real Square configuration.",
          });
        }
        return createTerminalDeviceCode({ name: input?.name });
      }),
    list: developerProcedure.query(async () => {
      if (resolvePaymentMode(process.env, await isPaymentsPaused()) !== "square") {
        return { devices: [], reason: "Square live payments are not connected yet (demo/paused)." };
      }
      return { devices: await listTerminalDevices({}), reason: null };
    }),
  }),
});

/**
 * Owner Simple Mode Square switch API (Lane D). Admin-only: Heather/Randy
 * owner roles only. Grok frontend renders plain-English screens from these
 * contracts; no token/secret value is ever returned.
 */
import { adminProcedure, developerProcedure, router } from "../_core/trpc";
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import {
  applySquareCatalogImport,
  buildSquareAuthorizeUrl,
  consumeSquareOAuthState,
  createSquareOAuthState,
  disconnectSquare,
  exchangeSquareOAuthCode,
  getSquareConnectionStatus,
  getSwitchReadiness,
  listSquareLocations,
  previewSquareCatalogImport,
  saveSquareConnection,
  selectSquareLocation,
} from "../squareConnect";

export async function assertReconnectAllowed(
  role: string,
  confirmReconnect: boolean,
  statusFn: typeof getSquareConnectionStatus = getSquareConnectionStatus,
): Promise<void> {
  const status = await statusFn();
  if (!status.connected) return;
  if (role !== "super_admin" || !confirmReconnect) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message:
        "Square is already connected. Reconnecting replaces the connected merchant, " +
        "so only the Developer login can do it, with explicit confirmation.",
    });
  }
}

async function guard<T>(fn: () => Promise<T>): Promise<T> {
  try { return await fn(); }
  catch (err: any) {
    if (err instanceof TRPCError) throw err;
    throw new TRPCError({ code: "BAD_REQUEST", message: String(err?.message ?? "Square switch step failed") });
  }
}

export const squareConnectRouter = router({
  /** Plain status for the Connect Square screen. Never includes tokens. */
  status: adminProcedure.query(async () => getSquareConnectionStatus()),

  /**
   * Start OAuth: returns the Square sign-in URL Heather taps.
   * Reconnect gate (audit High): while a merchant is already connected,
   * starting OAuth again replaces that merchant and its tokens — the
   * same power as disconnect, which is Developer-only. So a reconnect
   * requires the Developer login plus explicit confirmation; the first
   * connect stays Owner-friendly.
   */
  authorizeUrl: adminProcedure
    .input(z.object({ confirmReconnect: z.boolean().optional() }).optional())
    .mutation(async ({ ctx, input }) => guard(async () => {
      await assertReconnectAllowed(ctx.user.role, input?.confirmReconnect === true);
      const state = await createSquareOAuthState(ctx.user.id);
      return { authorizeUrl: buildSquareAuthorizeUrl({ state }), expiresInMinutes: 10 };
    })),

  /**
   * Finish OAuth. Grok's callback page forwards Square's code+state here
   * while the owner session is still signed in; state is one-time.
   */
  completeOAuth: adminProcedure
    .input(z.object({
      code: z.string().trim().min(1).max(2000),
      state: z.string().trim().min(32).max(500),
      confirmReconnect: z.boolean().optional(),
    }))
    .mutation(async ({ input, ctx }) => guard(async () => {
      // Re-check at completion: a connection may have appeared (or the
      // state may predate the gate) since authorizeUrl ran.
      await assertReconnectAllowed(ctx.user.role, input.confirmReconnect === true);
      const ok = await consumeSquareOAuthState(input.state, ctx.user.id);
      if (!ok) throw new Error("Square sign-in expired or was already used; tap Connect Square again");
      const tokens = await exchangeSquareOAuthCode({ code: input.code });
      return saveSquareConnection(tokens, ctx.user.id);
    })),

  locations: adminProcedure.query(async () => guard(async () => ({
    locations: await listSquareLocations(),
  }))),

  selectLocation: adminProcedure
    .input(z.object({ locationId: z.string().trim().min(1).max(255) }))
    .mutation(async ({ input, ctx }) => guard(() => selectSquareLocation(input.locationId, ctx.user.id))),

  disconnect: developerProcedure
    .input(z.object({ confirm: z.literal(true) }))
    .mutation(async ({ ctx }) => guard(() => disconnectSquare(ctx.user.id))),

  /** Read-only diff. Nothing is written until importApply is approved. */
  importPreview: adminProcedure.query(async () => guard(() => previewSquareCatalogImport())),

  importApply: adminProcedure
    .input(z.object({
      confirm: z.literal(true),
      approvedSquareItemIds: z.array(z.string().trim().min(1).max(255)).min(1).max(500),
      forceSquareItemIds: z.array(z.string().trim().min(1).max(255)).max(500).default([]),
    }))
    .mutation(async ({ input, ctx }) => guard(() => applySquareCatalogImport({
      approvedSquareItemIds: input.approvedSquareItemIds,
      forceSquareItemIds: input.forceSquareItemIds,
      actorUserId: ctx.user.id,
    }))),

  /** Plain-English switch checklist with explicit unverified blockers. */
  readiness: adminProcedure.query(async () => getSwitchReadiness()),
});

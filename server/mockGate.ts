import { TRPCError } from "@trpc/server";
import { isProductionLikeEnv } from "./nodeEnv";

const TRUE_VALUES = new Set(["1", "true", "yes", "on"]);

/**
 * Mock/demo procedures fabricate data or success and must never run as if
 * they were real production features. They are available only when an
 * operator explicitly opts in outside production:
 *
 *   NODE_ENV=development ENABLE_MOCK_DEMO_ROUTES=1
 *
 * The flag is deliberately ignored outside explicit development/test
 * (unset/staging/typo NODE_ENV fails closed), so copying a demo env
 * into a live deployment cannot re-enable fabricated behavior. The gated
 * mock routers (marketplace/spinner/referral/design/marketing) were
 * deleted Dec 24, 2026; this gate now guards only the inline
 * referrals/loyalty not-configured surfaces in server/routers.ts.
 */
export function isMockDemoEnabled(
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (isProductionLikeEnv(env)) return false;
  return TRUE_VALUES.has(
    (env.ENABLE_MOCK_DEMO_ROUTES ?? "").trim().toLowerCase()
  );
}

export function assertMockDemoEnabled(
  feature: string,
  env: NodeJS.ProcessEnv = process.env
): void {
  if (isMockDemoEnabled(env)) return;
  throw new TRPCError({
    code: "PRECONDITION_FAILED",
    message:
      `${feature} is not configured; mock/demo behavior is disabled. ` +
      "Set ENABLE_MOCK_DEMO_ROUTES=1 only in a non-production demo environment.",
  });
}

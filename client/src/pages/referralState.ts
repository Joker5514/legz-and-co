/**
 * Referral procedures are mock/demo-gated on the server: outside an explicit
 * non-production demo they throw PRECONDITION_FAILED ("not configured").
 * The UI must render that as an unavailable state, never as zero stats, a
 * placeholder code, or rewards presented as real.
 */
export function isReferralNotConfigured(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const e = error as { data?: { code?: string }; message?: string };
  if (e.data?.code === "PRECONDITION_FAILED") return true;
  return /not configured.*mock\/demo.*disabled/i.test(e.message ?? "");
}

export type ReferralViewState = "loading" | "not_configured" | "error" | "ready";

export function referralViewState(input: {
  isLoading: boolean;
  error: unknown;
  hasStats: boolean;
}): ReferralViewState {
  if (isReferralNotConfigured(input.error)) return "not_configured";
  if (input.error) return "error";
  if (input.isLoading || !input.hasStats) return "loading";
  return "ready";
}

/** Same mock-gate detection for other gated features (e.g. spinner). */
export const isMockNotConfigured = isReferralNotConfigured;

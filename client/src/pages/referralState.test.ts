import { describe, expect, it } from "vitest";
import { isReferralNotConfigured, referralViewState } from "./referralState";

describe("referral not-configured state", () => {
  it("detects the mock-gate PRECONDITION_FAILED error by code", () => {
    expect(isReferralNotConfigured({ data: { code: "PRECONDITION_FAILED" } })).toBe(true);
  });

  it("detects the mock-gate error by message", () => {
    expect(isReferralNotConfigured({
      message: "Referral mock is not configured; mock/demo behavior is disabled.",
    })).toBe(true);
  });

  it("does not treat other errors or success as not-configured", () => {
    expect(isReferralNotConfigured({ data: { code: "UNAUTHORIZED" } })).toBe(false);
    expect(isReferralNotConfigured(new Error("network down"))).toBe(false);
    expect(isReferralNotConfigured(null)).toBe(false);
    expect(isReferralNotConfigured(undefined)).toBe(false);
  });

  it("never renders ready/zero stats when the referral mock is disabled", () => {
    expect(referralViewState({
      isLoading: false,
      error: { data: { code: "PRECONDITION_FAILED" } },
      hasStats: false,
    })).toBe("not_configured");
    expect(referralViewState({ isLoading: false, error: new Error("boom"), hasStats: false })).toBe("error");
    expect(referralViewState({ isLoading: true, error: null, hasStats: false })).toBe("loading");
    expect(referralViewState({ isLoading: false, error: null, hasStats: true })).toBe("ready");
  });
});

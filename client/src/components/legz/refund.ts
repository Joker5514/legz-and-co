/** Refund amount handling in integer cents (never floats). The server re-checks the remainder. */
export type RefundParse = { ok: true; cents: number; full: boolean } | { ok: false; error: string };

export function parseRefundAmount(input: string, refundableCents: number): RefundParse {
  if (!Number.isInteger(refundableCents) || refundableCents <= 0) return { ok: false, error: "Nothing left to refund on this order." };
  const s = input.trim().replace(/^\$\s*/, "").replace(/,/g, "");
  if (s === "") return { ok: true, cents: refundableCents, full: true };
  const m = /^(\d{1,7})(?:\.(\d{1,2}))?$/.exec(s) ?? /^()\.(\d{1,2})$/.exec(s);
  if (!m) return { ok: false, error: "Enter an amount like 12.50." };
  const cents = Number(m[1] || "0") * 100 + Number((m[2] ?? "").padEnd(2, "0") || "0");
  if (cents <= 0) return { ok: false, error: "Amount must be more than $0.00." };
  if (cents > refundableCents) return { ok: false, error: "That's more than the refundable remainder." };
  return { ok: true, cents, full: cents === refundableCents };
}

/** Cents already promised back but not yet confirmed by Square. */
export function pendingRefundCents(refunds: readonly { status?: string | null; amountCents: number }[] | null | undefined): number {
  return (refunds ?? []).filter((r) => r.status === "pending").reduce((s, r) => s + (Number.isInteger(r.amountCents) ? r.amountCents : 0), 0);
}

/** Input text for a cents value, e.g. 1250 -> "12.50" (used to prefill the remainder). */
export function centsToInput(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) return "";
  return Math.floor(cents / 100) + "." + String(cents % 100).padStart(2, "0");
}

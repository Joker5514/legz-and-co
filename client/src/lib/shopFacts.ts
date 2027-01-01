/**
 * Verified customer-facing shop facts shared across pages.
 * Turnaround was previously stated as 2–3 business days on help/contact,
 * "not posted yet" on support, and an owner placeholder on order
 * confirmation. One fallback keeps those surfaces from contradicting
 * each other; an owner-set store turnaround still wins when present.
 */
export const VERIFIED_TURNAROUND = "Made to order in 2–3 business days after payment.";

/** Sentence form, e.g. for "Turnaround: …" lines and FAQ answers. */
export function turnaroundCopy(storeTurnaround?: string | null): string {
  const value = storeTurnaround?.trim();
  if (!value) return VERIFIED_TURNAROUND;
  return /[.!?]$/.test(value) ? value : value + ".";
}

/** True on routes where floating chat/design pills must not cover the task. */
export function shouldHideFloatingPills(path: string): boolean {
  const clean = (path || "/").split(/[?#]/)[0] || "/";
  return (
    clean === "/checkout" ||
    clean.startsWith("/checkout/") ||
    clean === "/admin" ||
    clean.startsWith("/admin/") ||
    clean === "/owner" ||
    clean.startsWith("/owner/") ||
    clean === "/order-confirmation" ||
    clean.startsWith("/order-confirmation/")
  );
}

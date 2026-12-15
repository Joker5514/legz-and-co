/**
 * Money helpers for the storefront UI. Amounts are integer cents end to end;
 * nothing here does float arithmetic on money (server/pricing.ts is the source
 * of truth for prices, shipping and tax).
 */

const MINUS = "\u2212";

/** True for a whole number of cents that is safe to format. */
export function isCents(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

/** 123456 -> "$1,234.56"; -500 -> "−$5.00". Throws on non-integer input. */
export function formatCents(cents: number): string {
  if (!isCents(cents)) throw new TypeError("formatCents expects integer cents, got " + String(cents));
  const abs = Math.abs(cents);
  const dollars = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const rem = (abs % 100).toString().padStart(2, "0");
  return (cents < 0 ? MINUS : "") + "$" + dollars + "." + rem;
}

/**
 * Parses a decimal(10,2) money string from the API ("19.99") into integer
 * cents by string parsing, not by multiplying a float. Numbers are routed
 * through toFixed(2) first. Returns null for anything that isn't money.
 */
export function decimalToCents(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  let s: string;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return null;
    s = value.toFixed(2);
  } else {
    s = value.trim();
  }
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const cents = Number(m[2]) * 100 + Number((m[3] ?? "0").padEnd(2, "0"));
  if (!Number.isSafeInteger(cents)) return null;
  return m[1] ? -cents : cents;
}

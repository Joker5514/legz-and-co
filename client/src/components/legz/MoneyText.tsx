import { cn } from "@/lib/utils";
import { formatCents, isCents } from "./money";

type Props = {
  /** Integer cents from the server. Floats are rejected, never rounded. */
  cents: number | null | undefined;
  /** Shown when there is no valid amount (defaults to an em dash). */
  fallback?: React.ReactNode;
  /** Prefix for display only, e.g. a refund shown as a deduction. */
  negative?: boolean;
  className?: string;
};

/**
 * Renders a money amount from integer cents. The final value is always in the
 * DOM from the first render: no count-up, no fade, no animated digits.
 */
export function MoneyText({ cents, fallback, negative, className }: Props) {
  if (!isCents(cents)) {
    return (
      <span className={cn("legz-num", className)} data-money="unavailable">
        {fallback ?? (
          <>
            <span aria-hidden="true">—</span>
            <span className="sr-only">Amount unavailable</span>
          </>
        )}
      </span>
    );
  }
  const text = formatCents(negative ? -Math.abs(cents) : cents);
  return (
    <span className={cn("legz-num", className)} data-money={cents}>
      {text}
    </span>
  );
}

export default MoneyText;

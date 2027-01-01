export * from "./types";
export * from "./nativeTapToPay";

/**
 * Terminal / payment-link / cash are server-driven: the POS page calls the
 * pos tRPC router (startTerminalCheckout / createPaymentLink / recordCash)
 * and polls pos.saleStatus. Their availability comes from pos.status so the
 * UI can disable a method with the server's plain reason (demo mode,
 * payments paused, no terminal paired) instead of guessing client-side.
 */
export interface PosMethodStatus {
  method: "tap_to_pay" | "terminal" | "payment_link" | "cash";
  available: boolean;
  reason?: string;
}

export function methodStatus(
  statuses: PosMethodStatus[] | undefined,
  method: PosMethodStatus["method"],
): PosMethodStatus {
  return (
    statuses?.find((s) => s.method === method) ?? {
      method,
      available: false,
      reason: "Checking payment options…",
    }
  );
}

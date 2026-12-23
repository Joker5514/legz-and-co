/**
 * Consequence copy for the owner kill switches. Every line describes what the
 * server actually does (server/phase4.ts, server/webhook.ts, server/routers/ops.ts).
 */
export type ConfirmCopy = { title: string; body: string[]; confirmLabel: string; tone: "danger" | "primary" };

/** Shopper-facing text the server returns while payments are paused (PAYMENTS_PAUSED_MESSAGE). */
export const PAUSED_SHOPPER_MESSAGE = "Payments are paused right now — your order is recorded and the owner will follow up to complete checkout. No charge was made.";

export function paymentsConfirm(nextLive: boolean, heldCount = 0): ConfirmCopy {
  if (!nextLive) {
    return {
      title: "Pause payments?",
      body: [
        "New checkouts are recorded without charging anyone. Shoppers see: “" + PAUSED_SHOPPER_MESSAGE + "”",
        "Incoming Square payment events are stored, not applied, until you resume. Orders already paid aren't changed.",
      ],
      confirmLabel: "Yes, pause payments",
      tone: "danger",
    };
  }
  return {
    title: "Resume payments?",
    body: [
      "Checkout starts charging through Square again.",
      heldCount > 0
        ? heldCount + " payment " + (heldCount === 1 ? "event needing attention replays" : "events needing attention replay") + " automatically, in order, as soon as you resume."
        : "No payment events are waiting to replay.",
    ],
    confirmLabel: "Yes, resume payments",
    tone: "primary",
  };
}

export function aiConfirm(nextEnabled: boolean, autoChannels: string[] = []): ConfirmCopy {
  if (!nextEnabled) {
    return {
      title: "Pause AI replies?",
      body: [
        "No AI reply is written or sent on any channel.",
        "Customers get “Thanks for reaching out — the owner will reply during business hours.” and each message becomes an escalation for you.",
      ],
      confirmLabel: "Yes, pause AI",
      tone: "danger",
    };
  }
  return {
    title: "Resume AI replies?",
    body: [
      "Each channel goes back to its own mode: OFF stays silent, DRAFT waits for your approval.",
      autoChannels.length
        ? "Set to AUTO, so these reply without review: " + autoChannels.join(", ") + "."
        : "No channel is set to AUTO, so nothing sends without your approval.",
    ],
    confirmLabel: "Yes, resume AI",
    tone: "primary",
  };
}

export function autoConfirm(channel: string): ConfirmCopy {
  return {
    title: "Switch " + channel + " to AUTO?",
    body: ["AI replies on " + channel + " send without your review, within the guardrails. Escalations still come to you.", "You can switch back to DRAFT at any time."],
    confirmLabel: "Yes, switch to AUTO",
    tone: "danger",
  };
}

/**
 * Payment events still needing owner attention/replay: held, failed, and
 * dead_letter. Replayed history never counts as pending.
 */
export function pendingHeld<T extends { status: string }>(events: readonly T[] | null | undefined): T[] {
  return (events ?? []).filter((e) => e.status === "held" || e.status === "failed" || e.status === "dead_letter");
}

export function heldEventStatusLabel(status: string): string {
  if (status === "dead_letter") return "Dead letter — needs reconciliation";
  if (status === "failed") return "Failed";
  if (status === "replayed") return "Replayed";
  return "Held";
}

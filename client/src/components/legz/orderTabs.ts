/** Order filters (server-side admin.orders.list) and the row's next-step label. */
export type OrderTab = { key: string; label: string; status?: "pending" | "confirmed" | "processing" | "shipped" | "delivered" | "cancelled" | "refunded"; paymentStatus?: string };

export const ORDER_TABS: OrderTab[] = [
  { key: "all", label: "All" },
  { key: "needs", label: "Needs action", status: "confirmed" },
  { key: "awaiting", label: "Awaiting payment", paymentStatus: "awaiting_payment" },
  { key: "printing", label: "Printing", status: "processing" },
  { key: "shipped", label: "Shipped", status: "shipped" },
  { key: "delivered", label: "Delivered", status: "delivered" },
  { key: "partrefund", label: "Part-refunded", paymentStatus: "partially_refunded" },
  { key: "refunded", label: "Refunded", status: "refunded" },
];

export function tabCount(tab: OrderTab, byStatus: Record<string, number> | null | undefined): number | null {
  if (!tab.status || !byStatus) return null;
  const v = byStatus[tab.status];
  return typeof v === "number" && v > 0 ? v : null;
}

/** The label for the row button. It only opens the order sheet; every change is confirmed there. */
export function rowAction(o: { status?: string | null; paymentStatus?: string | null }): { label: string; primary: boolean } {
  const pay = o.paymentStatus ?? "unpaid";
  if (pay === "partially_refunded") return { label: "Refund rest", primary: false };
  switch (o.status) {
    case "confirmed": return { label: "Start", primary: true };
    case "processing": return { label: "Ship", primary: true };
    case "shipped": return { label: "Mark delivered", primary: false };
    default: return { label: "View", primary: false };
  }
}

/**
 * Mirror server canTransitionOrderStatus(..., "cancelled"): cancellation is
 * available before shipping only while no money is held. Legacy NULL payment
 * status means unpaid, and awaiting_payment has a live Square link that the
 * server deactivates after cancellation.
 */
export function canCancelOrder(o: { status?: string | null; paymentStatus?: string | null }): boolean {
  const status = o.status ?? "pending";
  const pay = o.paymentStatus ?? "unpaid";
  return ["pending", "confirmed", "processing"].includes(status)
    && (pay === "unpaid" || pay === "awaiting_payment");
}

export function cancelOrderConfirmBody(o: {
  paymentStatus?: string | null;
  squarePaymentLinkId?: string | null;
}): string[] {
  if ((o.paymentStatus ?? "unpaid") === "awaiting_payment" || o.squarePaymentLinkId) {
    return [
      "The order will be cancelled and its Square payment link deactivated so it can't be paid afterwards.",
      "If Square already took payment but its update hasn't arrived yet, that paid checkout won't be deleted — the order will come back as paid/confirmed so you can fulfil it or refund the customer.",
    ];
  }
  return ["The order closes for good and can't be reopened. No payment was taken on it."];
}

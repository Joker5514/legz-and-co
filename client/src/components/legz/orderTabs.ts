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

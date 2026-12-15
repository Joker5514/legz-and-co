import { CheckCircle2, Circle, CircleDashed, PackageCheck, RotateCcw, Truck, XCircle, Clock, CreditCard } from "lucide-react";

/**
 * Order / payment status shown as icon + text (never colour alone - WCAG 1.4.1).
 * Colours are dark-theme safe (light text on tinted background).
 */
const ORDER: Record<string, { label: string; icon: any; cls: string }> = {
  pending: { label: "Pending", icon: Clock, cls: "border-zinc-500 text-zinc-200" },
  confirmed: { label: "Confirmed", icon: CheckCircle2, cls: "border-amber-400/70 text-amber-200" },
  processing: { label: "In production", icon: CircleDashed, cls: "border-amber-400/70 text-amber-200" },
  shipped: { label: "Shipped", icon: Truck, cls: "border-sky-400/70 text-sky-200" },
  delivered: { label: "Delivered", icon: PackageCheck, cls: "border-emerald-400/70 text-emerald-200" },
  cancelled: { label: "Cancelled", icon: XCircle, cls: "border-red-400/70 text-red-200" },
  refunded: { label: "Refunded", icon: RotateCcw, cls: "border-red-400/70 text-red-200" },
};
const PAYMENT: Record<string, { label: string; icon: any; cls: string }> = {
  unpaid: { label: "Unpaid", icon: Circle, cls: "border-zinc-500 text-zinc-300" },
  awaiting_payment: { label: "Awaiting payment", icon: Clock, cls: "border-amber-400/70 text-amber-200" },
  paid: { label: "Paid", icon: CreditCard, cls: "border-emerald-400/70 text-emerald-200" },
  partially_refunded: { label: "Partly refunded", icon: RotateCcw, cls: "border-amber-400/70 text-amber-200" },
  refunded: { label: "Refunded", icon: RotateCcw, cls: "border-red-400/70 text-red-200" },
};

const own = <T,>(m: Record<string, T>, k: string): T | undefined => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : undefined);

function Pill({ meta, fallback }: { meta?: { label: string; icon: any; cls: string }; fallback: string }) {
  const m = meta ?? { label: fallback, icon: Circle, cls: "border-zinc-500 text-zinc-300" };
  const Icon = m.icon;
  return (
    <span className={"inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium " + m.cls}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {m.label}
    </span>
  );
}
export function OrderStatusLabel({ status }: { status: string | null | undefined }) {
  return <Pill meta={own(ORDER, status ?? "pending")} fallback={status ?? "pending"} />;
}
export function PaymentStatusLabel({ status }: { status: string | null | undefined }) {
  return <Pill meta={own(PAYMENT, status ?? "unpaid")} fallback={status ?? "unpaid"} />;
}
export function formatCents(cents: number): string {
  return "$" + (cents / 100).toFixed(2);
}
export function formatMoney(value: string | number | null | undefined): string {
  const n = typeof value === "string" ? parseFloat(value) : value ?? 0;
  return "$" + (Number.isFinite(n) ? n : 0).toFixed(2);
}

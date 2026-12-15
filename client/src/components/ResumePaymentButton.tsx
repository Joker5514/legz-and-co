import { Button } from "@/components/ui/button";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";

/**
 * Lets a customer (re)start payment for an order that was saved but never
 * reached Square (e.g. createCheckout failed after the order was created).
 * Shown only for open orders that are still "unpaid": an order that is
 * awaiting_payment may already be paid and its webhook in flight, so it is
 * never offered a second payment link.
 */
export function canResumePayment(o: { status?: string | null; paymentStatus?: string | null; paymentProvider?: string | null } | null | undefined) {
  return !!o && (o.status ?? "pending") === "pending" && (o.paymentStatus ?? "unpaid") === "unpaid" && o.paymentProvider !== "demo";
}

export function ResumePaymentButton({ orderId }: { orderId: number }) {
  const checkout = trpc.payment.createCheckout.useMutation();
  const pay = async () => {
    try {
      const r = await checkout.mutateAsync({ orderId });
      if (r.mode === "square" && r.checkoutUrl) {
        window.location.href = r.checkoutUrl;
        return;
      }
      toast.info(r.message ?? "Payment isn't available right now; no charge was made.");
    } catch (e: any) {
      toast.error(e?.message ?? "Couldn't start payment. Please try again.");
    }
  };
  return (
    <Button className="min-h-11" onClick={pay} disabled={checkout.isPending}>
      {checkout.isPending ? "Starting payment…" : "Pay for this order"}
    </Button>
  );
}

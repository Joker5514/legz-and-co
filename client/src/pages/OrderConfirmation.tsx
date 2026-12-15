import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useRoute, useLocation } from "wouter";
import { CheckCircle, Clock, Info, PauseCircle, Loader2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { ResumePaymentButton } from "@/components/ResumePaymentButton";

/**
 * M8: the confirmation page shows the order's REAL payment state instead of
 * always saying "Order Confirmed! Thank you for your purchase".
 */
export default function OrderConfirmation() {
  const [, params] = useRoute("/order-confirmation/:id");
  const [, navigate] = useLocation();
  const orderId = Number(params?.id);
  const valid = Number.isInteger(orderId) && orderId > 0;
  const status = trpc.payment.getPaymentStatus.useQuery(
    { orderId },
    {
      enabled: valid,
      retry: false,
      // Square redirects here before its webhook lands; poll briefly while awaiting.
      refetchInterval: (q) => (q.state.data?.paymentStatus === "awaiting_payment" ? 4000 : false),
    }
  );

  const s = status.data;
  let icon = <Loader2 className="w-16 h-16 mx-auto mb-4 animate-spin" aria-hidden="true" />;
  let title = "Checking your order…";
  let body = "";
  if (!valid) { icon = <Info className="w-16 h-16 mx-auto mb-4" aria-hidden="true" />; title = "Order not found"; }
  // Only show the error when nothing is loaded; a failed background refetch keeps the last good status.
  else if (!s && status.error) { icon = <Info className="w-16 h-16 mx-auto mb-4" aria-hidden="true" />; title = "We couldn't load this order"; body = "Sign in with the account you ordered with, or check My Orders."; }
  else if (s) {
    if (s.paymentStatus === "paid") {
      icon = <CheckCircle className="w-16 h-16 mx-auto mb-4 text-emerald-400" aria-hidden="true" />;
      title = "Payment received"; body = "Thank you. Your order is confirmed and queued for production.";
    } else if (s.paymentStatus === "awaiting_payment") {
      icon = <Clock className="w-16 h-16 mx-auto mb-4 text-amber-300" aria-hidden="true" />;
      title = "Waiting for payment confirmation"; body = "We haven't recorded a payment for this order yet. If you paid, it will appear here once it's processed; this page updates automatically and you won't be charged twice.";
    } else if (s.paymentStatus === "refunded" || s.paymentStatus === "partially_refunded") {
      icon = <Info className="w-16 h-16 mx-auto mb-4" aria-hidden="true" />;
      title = s.paymentStatus === "refunded" ? "Order refunded" : "Order partly refunded"; body = "See your order details for the refund amount.";
    } else if (s.paymentsPaused) {
      icon = <PauseCircle className="w-16 h-16 mx-auto mb-4 text-amber-300" aria-hidden="true" />;
      title = "Order recorded - not charged"; body = "Online payments are paused right now. Your order was saved and no charge was made; the owner will follow up.";
    } else {
      icon = <Info className="w-16 h-16 mx-auto mb-4" aria-hidden="true" />;
      title = "Order recorded - not charged"; body = s.mode === "demo" ? "This site is in demo mode, so no payment was taken." : "Payment wasn't completed. You can finish paying from your order.";
    }
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-10" role="status" aria-live="polite">
            {icon}
            <h1 className="text-4xl font-bold mb-2">{title}</h1>
            {body && <p className="text-lg text-muted-foreground mb-2">{body}</p>}
            {valid && <p className="text-sm text-muted-foreground">Order ID: <span className="font-mono font-semibold">#{orderId}</span></p>}
          </div>

          <Card className="p-8 mb-6">
            <h2 className="text-2xl font-bold mb-4">What's next?</h2>
            <ol className="list-decimal pl-5 space-y-2 text-muted-foreground">
              <li>Once payment is confirmed, your order goes into production.</li>
              <li>You'll see status changes on your order page.</li>
              {/* TODO(owner): production turnaround and shipping times - not stated until the owner sets them. */}
              <li>Turnaround and shipping times: [placeholder - set by the owner].</li>
            </ol>
          </Card>

          <div className="flex flex-wrap gap-4 justify-center">
            {valid && s && s.paymentStatus === "unpaid" && s.mode !== "demo" && !s.paymentsPaused && s.status === "pending" && <ResumePaymentButton orderId={orderId} />}
            {valid && <Button variant="outline" className="min-h-11" onClick={() => navigate("/orders/" + orderId)}>View order details</Button>}
            <Button className="min-h-11" onClick={() => navigate("/products")}>Continue shopping</Button>
          </div>
        </div>
      </div>
    </div>
  );
}

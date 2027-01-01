import { useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { SignInCta } from "@/components/legz/SignInCta";
import { decimalToCents } from "@/components/legz/money";
import { ResumePaymentButton, canResumePayment } from "@/components/ResumePaymentButton";
import { customizationSummary } from "./storefront";
import { orderStageLabel } from "./OrderHistory";

/**
 * Order status + reorder. Reorder re-adds the exact product/variant/
 * customization lines via cart.addItem (server re-prices; a sold-out line
 * fails loudly per line, never silently). No fake carrier tracking/invoice.
 */
export default function OrderDetail() {
  const [, params] = useRoute("/orders/:orderId");
  const [, navigate] = useLocation();
  const orderId = params?.orderId ? parseInt(params.orderId, 10) : 0;
  const query = trpc.orders.getById.useQuery({ id: orderId }, { enabled: orderId > 0, retry: false });
  const addToCart = trpc.cart.addItem.useMutation();
  const utils = trpc.useUtils();
  const [reordering, setReordering] = useState(false);
  const order: any = query.data;

  const reorder = async () => {
    if (!order?.items?.length || reordering) return;
    setReordering(true);
    let added = 0;
    const failed: string[] = [];
    for (const item of order.items) {
      try {
        await addToCart.mutateAsync({
          productId: item.productId,
          variantId: item.variantId ?? undefined,
          quantity: item.quantity,
          customizationData: item.customizationData ?? undefined,
        });
        added++;
      } catch {
        failed.push("Product " + item.productId);
      }
    }
    setReordering(false);
    await Promise.all([utils.cart.quote.invalidate(), utils.cart.getItems.invalidate()]);
    if (added && !failed.length) {
      toast.success("Same order added to your cart — check the total before you pay.");
      navigate("/cart");
    } else if (added) {
      toast.error(added + " item(s) added, but " + failed.join(", ") + " couldn't be re-added (may be sold out). Check your cart.");
      navigate("/cart");
    } else {
      toast.error("None of those items could be re-added — they may be sold out. Nothing was charged.");
    }
  };

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-6 sm:px-10">
        <Link href="/orders" className="legz-btn legz-btn--ghost legz-btn--sm">← My orders</Link>
        {orderId <= 0 ? (
          <div className="legz-card mt-6"><EmptyState headingLevel={1} title="Order not found"
            action={<Link href="/orders" className="legz-btn legz-btn--primary">My orders</Link>} /></div>
        ) : query.isLoading ? (
          <div className="flex min-h-[30vh] items-center justify-center" role="status">
            <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="sr-only">Loading your order…</span>
          </div>
        ) : query.error && !order ? (
          <div className="legz-card mt-6">
            {(query.error as any)?.data?.code === "UNAUTHORIZED" ? (
              <EmptyState headingLevel={1} title="Sign in to see this order" body="Orders are saved to your account."
                action={<SignInCta label="Sign in" />} />
            ) : (
              <ErrorState headingLevel={1} title="We couldn't load this order"
                body={(query.error as any)?.data?.code === "NOT_FOUND" ? "That order number doesn't exist on this account." : "Check your connection and try again."}
                onRetry={() => void query.refetch()} retrying={query.isFetching} />
            )}
          </div>
        ) : !order ? (
          <div className="legz-card mt-6"><EmptyState headingLevel={1} title="Order not found"
            action={<Link href="/orders" className="legz-btn legz-btn--primary">My orders</Link>} /></div>
        ) : (
          <>
            <header className="mt-4">
              <h1 className="legz-h1" style={{ fontSize: "2.25rem" }}>Order {order.orderNumber}</h1>
              <p className="legz-muted mt-2" role="status">
                Placed {new Date(order.createdAt).toLocaleDateString()} · {orderStageLabel(order.status, order.paymentStatus)}
                {order.paymentStatus ? " · Payment: " + order.paymentStatus.replace(/_/g, " ") : ""}
              </p>
              {canResumePayment(order) && (
                <div className="flex flex-wrap items-center gap-3 mt-4">
                  <p className="legz-muted">This order is saved but hasn't been paid.</p>
                  <ResumePaymentButton orderId={order.id} />
                </div>
              )}
            </header>

            <section className="legz-card mt-6" aria-labelledby="items-h">
              <h2 id="items-h" className="legz-h3">What you ordered</h2>
              <ul className="mt-3 space-y-3">
                {(order.items ?? []).map((item: any) => (
                  <li key={item.id} className="flex flex-wrap justify-between gap-3">
                    <span>
                      <strong>{item.quantity} × Product {item.productId}</strong>
                      {customizationSummary(item.customizationData).length > 0 && (
                        <span className="block text-sm legz-muted">{customizationSummary(item.customizationData).join(" · ")}</span>
                      )}
                    </span>
                    <MoneyText cents={decimalToCents(item.totalPrice)} fallback="—" />
                  </li>
                ))}
              </ul>
              <dl className="mt-4 space-y-1 text-sm border-t pt-3" style={{ borderColor: "var(--line-700)" }}>
                <div className="flex justify-between"><dt className="legz-muted">Subtotal</dt><dd><MoneyText cents={decimalToCents(order.subtotal)} fallback="—" /></dd></div>
                <div className="flex justify-between"><dt className="legz-muted">Shipping / delivery</dt><dd><MoneyText cents={decimalToCents(order.shippingCost)} fallback="—" /></dd></div>
                <div className="flex justify-between"><dt className="legz-muted">Tax</dt><dd><MoneyText cents={decimalToCents(order.taxCost)} fallback="—" /></dd></div>
                <div className="flex justify-between font-bold text-base"><dt>Total</dt><dd><MoneyText cents={decimalToCents(order.total)} fallback="—" /></dd></div>
              </dl>
            </section>

            <section className="legz-card mt-6" aria-labelledby="track-h">
              <h2 id="track-h" className="legz-h3">Getting it to you</h2>
              {order.shippingAddress ? (
                <address className="not-italic legz-muted mt-2">
                  {order.shippingAddress.fullName}<br />
                  {order.shippingAddress.street1}{order.shippingAddress.street2 ? ", " + order.shippingAddress.street2 : ""}<br />
                  {order.shippingAddress.city}{order.shippingAddress.state ? ", " + order.shippingAddress.state : ""} {order.shippingAddress.postalCode}
                </address>
              ) : <p className="legz-muted mt-2">No shipping address on this order.</p>}
              <p className="legz-muted mt-3">
                Status above is the real order status. A carrier tracking number isn't posted here yet —
                if your order shows shipped/ready and you need tracking or pickup details,{" "}
                <Link href="/support" className="legz-link">contact the store</Link> with order {order.orderNumber}.
              </p>
              <div className="flex flex-wrap gap-3 mt-4">
                <button type="button" className="legz-btn legz-btn--primary legz-btn--lg"
                  disabled={reordering || !(order.items?.length)} aria-busy={reordering || undefined}
                  onClick={() => void reorder()}>
                  {reordering ? "Adding to cart…" : "Order this again"}
                </button>
                <Link href="/support" className="legz-btn legz-btn--secondary legz-btn--lg">Help with this order</Link>
              </div>
            </section>
          </>
        )}
      </main>
      <StoreFooter />
    </div>
  );
}

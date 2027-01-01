import { useState } from "react";
import { Link } from "wouter";
import { Loader2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { MoneyText } from "@/components/legz/MoneyText";

/**
 * Guest order tracking on orders.track({orderNumber, contact}).
 * The server returns the same NOT_FOUND for a wrong contact as for a
 * missing order, and never returns addresses or contact details —
 * this page shows only what that contract returns.
 */
export default function TrackOrder() {
  const [orderNumber, setOrderNumber] = useState("");
  const [contact, setContact] = useState("");
  const [submitted, setSubmitted] = useState<{ orderNumber: string; contact: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const track = trpc.orders.track.useQuery(submitted ?? { orderNumber: "", contact: "" }, {
    enabled: !!submitted,
    retry: false,
  });
  const r: any = track.data;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderNumber.trim() || contact.trim().length < 3) {
      setFormError("Enter your order number and the email or phone you used at checkout.");
      return;
    }
    setFormError(null);
    setSubmitted({ orderNumber: orderNumber.trim(), contact: contact.trim() });
  };

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-8 sm:px-10">
        <h1 className="legz-h1 legz-gradient-text">Track your order</h1>
        <p className="legz-muted mt-2">
          No account needed. Use the order number from your confirmation and the
          email or phone you gave at checkout.
        </p>

        <form className="legz-card mt-6 flex flex-col gap-4" onSubmit={submit} noValidate aria-labelledby="track-h">
          <h2 id="track-h" className="legz-h3">Find my order</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="legz-input">
              <label htmlFor="track-order">Order number</label>
              <input id="track-order" className="legz-field" value={orderNumber}
                onChange={(e) => setOrderNumber(e.target.value)} autoComplete="off"
                maxLength={50} placeholder="e.g. LGZ-1234" />
            </div>
            <div className="legz-input">
              <label htmlFor="track-contact">Email or phone used at checkout</label>
              <input id="track-contact" className="legz-field" value={contact}
                onChange={(e) => setContact(e.target.value)} autoComplete="email"
                maxLength={320} placeholder="you@example.com or 251-555-0100" />
            </div>
          </div>
          {formError && <p className="legz-err" role="alert">{formError}</p>}
          <button type="submit" className="legz-btn legz-btn--primary legz-btn--lg min-h-11"
            disabled={track.isFetching} aria-busy={track.isFetching || undefined}>
            {track.isFetching
              ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Looking…</>
              : "Track order"}
          </button>
        </form>

        {submitted && track.error && !r && (
          <section className="legz-card mt-6" role="alert">
            <h2 className="legz-h3">We couldn't find that order</h2>
            <p className="legz-muted mt-2">
              {(track.error as any)?.message ??
                "Check the order number and the email or phone used at checkout."}
            </p>
            <p className="legz-muted mt-2">
              Still stuck? <Link href="/support" className="legz-link">Contact the store</Link> with your order number.
            </p>
          </section>
        )}

        {r && (
          <section className="legz-card mt-6 flex flex-col gap-4" aria-labelledby="track-result-h">
            <div>
              <h2 id="track-result-h" className="legz-h3">Order {r.orderNumber}</h2>
              <p className="legz-muted mt-1">
                {r.statusLabel} · {r.paymentLabel} ·{" "}
                {r.fulfillmentMethod === "pickup" ? "Pickup"
                  : r.fulfillmentMethod === "delivery" ? "Local delivery" : "Shipping"}
              </p>
              {r.turnaround && <p className="legz-muted">Turnaround: {r.turnaround}.</p>}
              {r.pickup && (r.pickup.location || r.pickup.hours) && (
                <p className="legz-muted">
                  Pickup: {[r.pickup.location, r.pickup.hours].filter(Boolean).join(" · ")}
                </p>
              )}
              {r.trackingNumber && (
                <p className="legz-muted">
                  Carrier tracking: {r.carrier ? r.carrier + " " : ""}{r.trackingNumber}
                </p>
              )}
            </div>

            <ol className="flex flex-col gap-2" aria-label="Order progress">
              {(r.timeline ?? []).map((step: any) => (
                <li key={step.key} className="flex items-center gap-3 min-h-11"
                  aria-current={step.state === "current" ? "step" : undefined}>
                  <span aria-hidden="true">{step.state === "done" ? "✓" : step.state === "current" ? "●" : "○"}</span>
                  <span className={step.state === "todo" ? "legz-faint" : "font-semibold"}>{step.label}</span>
                  {step.state === "current" && <span className="legz-faint text-sm">(current step)</span>}
                </li>
              ))}
            </ol>

            <div>
              <h3 className="font-semibold">Items</h3>
              <ul className="mt-2 flex flex-col gap-2 text-sm">
                {(r.items ?? []).map((item: any, i: number) => (
                  <li key={i} className="flex justify-between gap-3">
                    <span className="min-w-0">
                      {item.name} × {item.quantity}
                      {item.variant && (
                        <span className="block legz-muted">
                          {[item.variant.name, item.variant.size, item.variant.color, item.variant.material]
                            .filter(Boolean).join(" · ")}
                        </span>
                      )}
                      {item.personalizationText && (
                        <span className="block legz-muted">Name on it: {item.personalizationText}</span>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="text-sm flex flex-col gap-1">
              <p className="flex justify-between"><span className="legz-muted">Subtotal</span><MoneyText cents={r.subtotalCents} /></p>
              <p className="flex justify-between"><span className="legz-muted">Pickup / delivery / shipping</span><MoneyText cents={r.fulfillmentCents} /></p>
              <p className="flex justify-between"><span className="legz-muted">Tax</span><MoneyText cents={r.taxCents} /></p>
              <p className="flex justify-between font-bold"><span>Total</span><MoneyText cents={r.totalCents} /></p>
              {r.refundedCents > 0 && (
                <p className="flex justify-between"><span className="legz-muted">Refunded</span><MoneyText cents={r.refundedCents} /></p>
              )}
            </div>
            <p className="text-sm legz-faint">
              Something wrong? <Link href="/support" className="legz-link">Contact the store</Link> with order {r.orderNumber}.
            </p>
          </section>
        )}
      </main>
      <StoreFooter />
    </div>
  );
}

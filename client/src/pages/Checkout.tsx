import { trpc } from "@/lib/trpc";
import { Link, useLocation } from "wouter";
import { AlertTriangle, Loader2, ShoppingBag } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { CheckoutStepper } from "@/components/legz/CheckoutStepper";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { Reveal } from "@/components/legz/Reveal";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { Tilt } from "@/components/legz/Tilt";
import { TrustBar } from "@/components/legz/TrustBar";
import { EMPTY_FORM, FIELD_ORDER, validateCheckout, type CheckoutForm, type FieldErrors } from "./checkoutValidation";
import { customizationSummary, fulfillmentOptions, personalizationFromCustomization, validateFulfillment, type FulfillmentKind } from "./storefront";
import { SignInCta } from "@/components/legz/SignInCta";

const STEPS = [
  { label: "Cart", state: "done" as const },
  { label: "Shipping", state: "on" as const },
  { label: "Pay on Square", state: "pending" as const },
];

/**
 * Checkout (mockup c06): address + email, then Square's hosted page.
 * Money shown here is cart.quote (server-priced, integer cents); the order is
 * re-priced by orders.create, and no money value is ever sent from the client.
 */
export default function Checkout() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const { data: cartItems, isLoading: cartLoading, error: cartError, refetch: refetchCart, isFetching: cartFetching } = trpc.cart.getItems.useQuery(undefined, { retry: false });
  const createOrderMutation = trpc.orders.create.useMutation();
  const createCheckoutMutation = trpc.payment.createCheckout.useMutation();
  const storeStatus = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const [fulfillment, setFulfillment] = useState<FulfillmentKind | "">("");
  // Server re-quotes per fulfillment method; its total is the truth.
  const quote = trpc.cart.quote.useQuery(
    fulfillment ? { fulfillmentMethod: fulfillment } : undefined,
    { retry: false },
  );
  const [fulfillmentError, setFulfillmentError] = useState<string | null>(null);
  const fulfillOpts = fulfillmentOptions(storeStatus.data as any);
  useEffect(() => {
    if (fulfillment || !fulfillOpts.length) return;
    // Mirror server defaultFulfillmentMethod: shipping, then delivery, then pickup.
    const preferred = (["shipping", "delivery", "pickup"] as const)
      .find((k) => fulfillOpts.some((o) => o.kind === k));
    if (preferred) setFulfillment(preferred);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storeStatus.data]);
  const addressRequired = fulfillment !== "pickup";
  // Quote blockers are for the chosen method; storeStatus blockers (default
  // method) are only a fallback until the quote lands.
  const blockers: string[] =
    (quote.data as any)?.checkoutBlockers ?? (storeStatus.data as any)?.checkoutBlockers ?? [];
  const fulfillmentPolicy: string | undefined =
    (quote.data as any)?.fulfillmentPolicy ?? (storeStatus.data as any)?.fulfillmentPolicy;
  const customById = new Map((cartItems ?? []).map((i: any) => [i.id, customizationSummary(i.customizationData)]));

  const [form, setForm] = useState<CheckoutForm>(EMPTY_FORM);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [touched, setTouched] = useState<Partial<Record<keyof CheckoutForm, boolean>>>({});
  const refs = useRef<Partial<Record<keyof CheckoutForm, HTMLInputElement | HTMLSelectElement | null>>>({});
  const submitting = createOrderMutation.isPending || createCheckoutMutation.isPending;

  const totals = quote.data?.totals ?? null;
  const lines = quote.data?.lines ?? [];
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);

  const onChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const name = e.target.name as keyof CheckoutForm;
    const next = { ...form, [name]: e.target.value };
    setForm(next);
    // Once a field has been left, keep its message in step with what's typed.
    if (touched[name]) setErrors((prev) => ({ ...prev, [name]: validateCheckout(next, { addressRequired })[name] }));
  };
  const onBlur = (e: React.FocusEvent<HTMLInputElement | HTMLSelectElement>) => {
    const name = e.target.name as keyof CheckoutForm;
    setTouched((t) => ({ ...t, [name]: true }));
    setErrors((prev) => ({ ...prev, [name]: validateCheckout(form, { addressRequired })[name] }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    const found = validateCheckout(form, { addressRequired });
    setErrors(found);
    setTouched(Object.fromEntries(FIELD_ORDER.map((k) => [k, true])));
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) {
      refs.current[first]?.focus();
      return;
    }
    const fErr = validateFulfillment(storeStatus.data as any, fulfillment);
    setFulfillmentError(fErr);
    if (fErr) { document.getElementById("fulfillment-group")?.focus(); return; }
    if (storeStatus.data && !storeStatus.data.acceptingOrders) {
      toast.error(storeStatus.data.message + " You have not been charged.");
      return;
    }
    if (!cartItems || cartItems.length === 0) {
      toast.error("Your cart is empty");
      return;
    }

    let order: { id: number; orderNumber: string };
    try {
      // Server computes all pricing from product/variant IDs — no money
      // values are sent from the client.
      // C3: the address collected here is sent, stored and linked to the order;
      // the cart is cleared in the same server transaction.
      order = await createOrderMutation.mutateAsync({
        fromCart: true,
        fulfillmentMethod: fulfillment || "shipping",
        contactEmail: form.email.trim() || undefined,
        contactPhone: form.phone.trim() || undefined,
        // Pickup needs no address; delivery/shipping send the collected one.
        shippingAddress: addressRequired ? {
          fullName: form.fullName.trim(),
          street1: form.street1.trim(),
          street2: form.street2.trim() || undefined,
          city: form.city.trim(),
          state: form.state.trim() || undefined,
          postalCode: form.postalCode.trim(),
          country: form.country.trim() || "US",
          phone: form.phone.trim() || undefined,
        } : undefined,
        items: cartItems.map((item) => ({
          productId: item.productId,
          variantId: item.variantId || undefined,
          quantity: item.quantity,
          personalization: personalizationFromCustomization(item.customizationData),
          customizationData: {
            ...(item.customizationData && typeof item.customizationData === "object" ? item.customizationData : {}),
          },
        })),
      });
    } catch (error: any) {
      // Only validation messages are shown to shoppers; anything else stays generic.
      const msg = (error?.data?.code === "BAD_REQUEST" || error?.data?.code === "PRECONDITION_FAILED") && error?.message
        ? error.message + " You have not been charged."
        : "Failed to place order. Please try again. You have not been charged.";
      toast.error(msg);
      return;
    }
    // The order now exists and the ordered lines left the cart. Refresh the
    // cart only after checkout so this form stays on screen while it runs.
    const refreshCart = () => Promise.all([utils.cart.getItems.invalidate(), utils.cart.quote.invalidate()]);
    try {
      const checkout = await createCheckoutMutation.mutateAsync({ orderId: order.id });
      await refreshCart();
      if (checkout.mode === "square" && checkout.checkoutUrl) {
        toast.success("Redirecting to Square checkout…");
        window.location.href = checkout.checkoutUrl;
        return;
      }
      toast.success(checkout.message ?? "Order recorded — no charge was made.");
      navigate("/order-confirmation/" + order.id);
    } catch {
      await refreshCart();
      toast.error("Order " + order.orderNumber + " was saved, but payment couldn't start. You can pay from the order page.");
      navigate("/orders/" + order.id);
    }
  };

  const field = (name: keyof CheckoutForm, label: string, opts: { type?: string; autoComplete?: string; maxLength: number; required?: boolean; inputMode?: "numeric" | "email" | "tel" | "text"; className?: string }) => {
    const id = "chk-" + name;
    const err = touched[name] ? errors[name] : undefined;
    return (
      <div className={"legz-input " + (opts.className ?? "")}>
        <label htmlFor={id}>
          {label}
          {!opts.required && <span className="legz-faint font-normal"> (optional)</span>}
        </label>
        <input
          id={id}
          ref={(el) => { refs.current[name] = el; }}
          className="legz-field"
          name={name}
          type={opts.type ?? "text"}
          inputMode={opts.inputMode}
          autoComplete={opts.autoComplete}
          maxLength={opts.maxLength}
          value={form[name]}
          onChange={onChange}
          onBlur={onBlur}
          aria-required={opts.required || undefined}
          aria-invalid={err ? true : undefined}
          aria-describedby={err ? id + "-err" : undefined}
        />
        {err && (
          <span id={id + "-err"} className="legz-err">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {err}
          </span>
        )}
      </div>
    );
  };

  let content: React.ReactNode;
  if (cartLoading || quote.isLoading) {
    content = (
      <div className="flex min-h-[40vh] items-center justify-center" role="status">
        <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">Loading checkout…</span>
      </div>
    );
  } else if ((cartError && !cartItems) || (quote.error && !quote.data)) {
    const unauth = (cartError as any)?.data?.code === "UNAUTHORIZED" || (quote.error as any)?.data?.code === "UNAUTHORIZED";
    content = unauth ? (
      <div className="legz-card mt-8">
        <EmptyState icon={ShoppingBag} title="Sign in to check out"
          body="Your cart and choices are saved to your account."
          action={<SignInCta label="Sign in" />} />
      </div>
    ) : (
      <div className="legz-card mt-8">
        <ErrorState
          title="We couldn't load checkout"
          body="Your cart is safe. Check your connection and try again."
          onRetry={() => { void refetchCart(); void quote.refetch(); }}
          retrying={cartFetching || quote.isFetching}
        />
      </div>
    );
  } else if (!cartItems || cartItems.length === 0) {
    content = (
      <div className="legz-card mt-8">
        <EmptyState icon={ShoppingBag} title="Your cart is empty" body="Add something to your cart to check out." action={<Link href="/products" className="legz-btn legz-btn--primary">Shop the collection</Link>} />
      </div>
    );
  } else {
    content = (
      <form id="checkout-form" onSubmit={handleSubmit} noValidate className="mt-6 grid items-start gap-6 lg:grid-cols-[1.3fr_.8fr] lg:gap-8">
        <Reveal i={2} as="section" className="legz-card flex flex-col gap-5" aria-labelledby="ship-h">
          <h2 id="ship-h" className="legz-h3">{fulfillment === "pickup" ? "Who is picking up?" : "Where should we send it?"}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {field("fullName", "Full name", { autoComplete: "name", maxLength: 255, required: true })}
            {field("email", "Email (for receipt & tracking)", { type: "email", inputMode: "email", autoComplete: "email", maxLength: 320 })}
          </div>
          {field("phone", "Phone (for pickup/delivery updates)", { type: "tel", inputMode: "tel", autoComplete: "tel", maxLength: 32 })}
          <p className="text-sm legz-faint -mt-2">Email or phone is required — that's how you track your order.</p>
          {addressRequired && (<>
          {field("street1", "Street address", { autoComplete: "address-line1", maxLength: 255, required: true })}
          {field("street2", "Apartment, suite, etc.", { autoComplete: "address-line2", maxLength: 255 })}
          <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
            {field("city", "City", { autoComplete: "address-level2", maxLength: 100, required: true })}
            {field("state", "State", { autoComplete: "address-level1", maxLength: 100, required: form.country === "US" })}
            {field("postalCode", form.country === "US" ? "ZIP" : "Postal code", { autoComplete: "postal-code", inputMode: form.country === "US" ? "numeric" : "text", maxLength: 20, required: true })}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="legz-input">
              <label htmlFor="chk-country">Country</label>
              <select id="chk-country" ref={(el) => { refs.current.country = el; }} name="country" className="legz-field" value={form.country} onChange={onChange} autoComplete="country">
                <option value="US">United States</option>
                <option value="CA">Canada</option>
                <option value="GB">United Kingdom</option>
                <option value="AU">Australia</option>
              </select>
            </div>
          </div>
          </>)}

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 font-semibold">How do you want to get it?</legend>
            <div id="fulfillment-group" tabIndex={-1} className="flex flex-col gap-3" role="radiogroup"
              aria-label="Pickup, delivery or shipping"
              aria-invalid={fulfillmentError ? true : undefined}
              aria-describedby={fulfillmentError ? "fulfillment-err" : undefined}>
              {fulfillOpts.length > 0 ? fulfillOpts.map((o) => (
                <button key={o.kind} type="button" role="radio" aria-checked={fulfillment === o.kind}
                  className={"legz-option text-left min-h-11" + (fulfillment === o.kind ? " legz-option--selected" : "")}
                  onClick={() => { setFulfillment(o.kind); setFulfillmentError(null); }}>
                  <span><strong>{o.label}</strong><span className="block text-sm legz-muted">{o.detail}</span></span>
                  <span className="font-semibold">{o.feeCents === null ? "Fee at total" : o.feeCents === 0 ? "Free" : <MoneyText cents={o.feeCents} />}</span>
                </button>
              )) : (
                <div className="legz-option" role="status">
                  <span>The store hasn't set pickup, delivery or shipping yet, so checkout is paused. You have not been charged.</span>
                </div>
              )}
            </div>
            {fulfillmentError && <p id="fulfillment-err" className="legz-err" role="alert">{fulfillmentError}</p>}
            {storeStatus.data?.turnaround && (
              <p className="text-sm legz-muted">Turnaround: {storeStatus.data.turnaround}.</p>
            )}
            {fulfillOpts.length > 0 && (
              <p className="text-sm legz-faint">The fee above is the store's set fee. The server total on the right is exactly what Square charges — check it matches before you pay, and contact us if it doesn't.</p>
            )}
            {fulfillmentPolicy && <p className="text-sm legz-muted">{fulfillmentPolicy}</p>}
          </fieldset>
          <p className="text-sm legz-faint">Next you'll pay on Square's secure page. We never see your card number.</p>
        </Reveal>

        <Reveal i={3} solid as="aside" className="lg:sticky lg:top-24" aria-label="Order summary">
          <Tilt max={4} className="legz-card legz-card--raised flex flex-col gap-3">
          <h2 className="legz-h3 legz-z">Order summary</h2>
          <ul className="flex flex-col gap-2 text-sm">
            {lines.map((l) => (
              <li key={l.cartItemId} className="flex justify-between gap-3">
                <span className="min-w-0 legz-muted">{(l.name ?? "Product #" + l.productId) + " × " + l.quantity}
                  {(customById.get(l.cartItemId) ?? []).length > 0 && (
                    <span className="block text-xs">{(customById.get(l.cartItemId) ?? []).join(" · ")}</span>)}
                </span>
                <MoneyText cents={l.lineCents} />
              </li>
            ))}
          </ul>
          <hr className="legz-rule" />
          <Row label={"Subtotal (" + itemCount + (itemCount === 1 ? " item)" : " items)")}><MoneyText cents={totals?.subtotalCents} /></Row>
          <Row label={fulfillment === "pickup" ? "Pickup" : fulfillment === "delivery" ? "Local delivery" : "Shipping"}><MoneyText cents={(totals as any)?.fulfillmentCents ?? totals?.shippingCents} /></Row>
          <Row label="Tax"><MoneyText cents={totals?.taxCents} /></Row>
          <hr className="legz-rule" />
          <div className="flex items-baseline justify-between">
            <span className="font-bold">Total</span>
            <MoneyText cents={totals?.totalCents} className="text-[22px] font-bold" />
          </div>
          {quote.data?.issue && <p className="text-sm" role="alert" style={{ color: "var(--danger)" }}>{quote.data.issue}</p>}
          {blockers.length > 0 && (
            <div className="text-sm" role="alert">
              <p className="font-semibold">Checkout is paused:</p>
              <ul className="list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </div>
          )}
          <p className="text-xs legz-faint">Totals are priced on the server; you pay exactly this on Square.</p>
          <button type="submit" className="legz-btn legz-btn--primary legz-btn--lg legz-btn--block legz-desktop-only" disabled={submitting || !totals || blockers.length > 0} aria-busy={submitting || undefined}>
            {submitting ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> Placing your order…</> : "Continue to secure payment"}
          </button>
          <Link href="/cart" className="legz-btn legz-btn--ghost legz-btn--sm legz-btn--block">Back to cart</Link>
          <TrustBar items={["Square secure checkout", "Card details never touch this site"]} />
        </Tilt>
        </Reveal>
      </form>
    );
  }

  const ready = !!cartItems && cartItems.length > 0 && !cartLoading;
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader secure />
      <main className={"mx-auto max-w-[1280px] px-4 pb-16 pt-7 sm:px-10" + (ready ? " legz-has-sticky" : "")}>
        <Reveal i={0} as="header" className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="legz-h2 legz-gradient-text">Checkout</h1>
          <CheckoutStepper steps={STEPS} />
        </Reveal>
        {content}
      </main>
      {ready && (
        <div className="legz-stickybar">
          <div className="flex flex-col">
            <span className="text-xs legz-faint">Total</span>
            <MoneyText cents={totals?.totalCents} className="font-bold" />
          </div>
          <button type="submit" form="checkout-form" className="legz-btn legz-btn--primary flex-1" disabled={submitting || !totals || blockers.length > 0}>
            {submitting ? "Placing order…" : "Pay on Square"}
          </button>
        </div>
      )}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="legz-muted">{label}</span>
      {children}
    </div>
  );
}

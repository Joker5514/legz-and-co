import { trpc } from "@/lib/trpc";
import { Link, useLocation } from "wouter";
import { Loader2, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { AuthRequired } from "@/components/legz/AuthRequired";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { Placeholder } from "@/components/legz/Placeholder";
import { Reveal } from "@/components/legz/Reveal";
import { StoreLayout } from "@/components/legz/StoreLayout";
import { TeeStage } from "@/components/legz/TeeStage";
import { Tilt } from "@/components/legz/Tilt";
import { TrustBar } from "@/components/legz/TrustBar";
import { shopperToast } from "@/components/legz/shopperToast";
import { isAuthError } from "@/lib/authError";
import { personalizationText } from "@/lib/personalization";

/**
 * Cart. Lines and totals come from cart.quote integer cents.
 * Size, colour and personalization stay on the cart line through checkout.
 */
export default function Cart() {
  const [, navigate] = useLocation();
  const { isAuthenticated, loading: authLoading } = useAuth();
  const quote = trpc.cart.quote.useQuery(undefined, { enabled: isAuthenticated, retry: false });
  const items = trpc.cart.getItems.useQuery(undefined, { enabled: isAuthenticated, retry: false });
  const utils = trpc.useUtils();
  const removeItem = trpc.cart.removeItem.useMutation();
  const updateQuantity = trpc.cart.updateQuantity.useMutation();
  const busy = removeItem.isPending || updateQuantity.isPending;

  const refresh = () => Promise.all([utils.cart.quote.invalidate(), utils.cart.getItems.invalidate()]);
  const extras = new Map((items.data ?? []).map((it) => [it.id, it]));

  const onRemove = async (cartItemId: number, name: string) => {
    try {
      await removeItem.mutateAsync({ cartItemId });
      shopperToast.success("Removed " + name);
      await refresh();
    } catch {
      shopperToast.error("Couldn't remove that item. Please try again.");
    }
  };

  const onQuantity = async (cartItemId: number, quantity: number) => {
    if (quantity < 1 || quantity > 999) return;
    try {
      await updateQuantity.mutateAsync({ cartItemId, quantity });
      shopperToast.success("Quantity updated");
      await refresh();
    } catch {
      shopperToast.error("Couldn't update the quantity. Please try again.");
    }
  };

  const q = quote.data;
  const lines = q?.lines ?? [];
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
  const totals = q?.totals ?? null;
  const showContent = !!q;

  let body: React.ReactNode;
  if (authLoading || (isAuthenticated && quote.isLoading && !q)) {
    body = (
      <div className="flex min-h-[40vh] items-center justify-center" role="status">
        <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">Loading your cart…</span>
      </div>
    );
  } else if (!isAuthenticated || isAuthError(quote.error)) {
    body = (
      <div className="mt-8">
        <AuthRequired
          headingLevel={2}
          title="Sign in to view your cart"
          body="Your cart is saved to your account. Sign in to see items, sizes and personalization."
        />
      </div>
    );
  } else if (quote.error && !q) {
    body = (
      <div className="legz-card mt-8">
        <ErrorState
          title="We couldn't load your cart"
          body="Check your connection and try again. Nothing in your cart has changed."
          onRetry={() => void quote.refetch()}
          retrying={quote.isFetching}
        />
      </div>
    );
  } else if (lines.length === 0) {
    body = (
      <div className="legz-card mt-8">
        <EmptyState
          icon={ShoppingBag}
          title="Your cart is empty"
          body="Find a piece you love, or design your own with AI."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link href="/products" className="legz-btn legz-btn--primary">Shop the collection</Link>
              <Link href="/design-generator" className="legz-btn legz-btn--secondary">Design with AI</Link>
            </div>
          }
        />
      </div>
    );
  } else {
    body = (
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[1.45fr_.9fr] lg:gap-8">
        <Reveal i={1} className="legz-card" aria-label="Items in your cart" as="section">
          <ul className="flex flex-col">
            {lines.map((l, idx) => {
              const name = l.name ?? "Product #" + l.productId;
              const extra = extras.get(l.cartItemId);
              const custom = personalizationText(extra?.customizationData);
              return (
                <li key={l.cartItemId} className="flex min-w-0 flex-wrap items-center gap-4 py-4 sm:flex-nowrap" style={idx > 0 ? { borderTop: "1px solid var(--line-700)" } : undefined}>
                  <TeeStage size="sm" interactive alt={name} />
                  <div className="min-w-0 flex-1">
                    <h2 className="line-clamp-2 font-sans text-base font-semibold">{name}</h2>
                    {custom && <p className="text-sm">Personalization: <b>{custom}</b></p>}
                    <p className="text-sm legz-muted"><MoneyText cents={l.unitCents} /> each</p>
                    <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
                      <div className="legz-qty" role="group" aria-label={"Quantity for " + name}>
                        <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label={"Decrease quantity for " + name} disabled={busy || l.quantity <= 1} aria-busy={busy || undefined} onClick={() => void onQuantity(l.cartItemId, l.quantity - 1)}>
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="legz-qty__v legz-num" aria-live="polite">{l.quantity}</span>
                        <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label={"Increase quantity for " + name} disabled={busy || l.quantity >= 999} aria-busy={busy || undefined} onClick={() => void onQuantity(l.cartItemId, l.quantity + 1)}>
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <button type="button" className="legz-btn legz-btn--sm ml-1 px-3 legz-faint" style={{ background: "transparent" }} disabled={busy} aria-busy={busy || undefined} aria-label={"Remove " + name} onClick={() => void onRemove(l.cartItemId, name)}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove
                      </button>
                    </div>
                  </div>
                  <div className="ml-auto text-right text-xl font-bold sm:text-[22px]">
                    <MoneyText cents={l.lineCents} />
                  </div>
                </li>
              );
            })}
          </ul>
          {q?.issue && (
            <p className="mt-2 rounded-xl border-2 p-3 text-sm" role="alert" style={{ borderColor: "var(--danger)", color: "var(--text-100)" }}>
              <strong style={{ color: "var(--danger)" }}>Can't check out yet:</strong> {q.issue} Remove the item to continue.
            </p>
          )}
          {/* Shipping/tax wording comes only from server/pricing.ts shippingPolicyText() via cart.quote. */}
          {q?.shippingPolicy && (
            <p className="mt-3 rounded-xl px-4 py-3 text-sm text-center" style={{ border: "1px solid var(--gold-700)", background: "oklch(0.755 0.133 86.6 / 7%)", color: "var(--gold-300)" }}>
              {q.shippingPolicy}
            </p>
          )}
        </Reveal>

        <Reveal i={2} solid as="aside" className="lg:sticky lg:top-24" aria-label="Order summary">
          <Tilt max={4} className="legz-card legz-card--raised flex flex-col gap-3">
            <h2 className="legz-h3 legz-z">Order summary</h2>
            <SummaryRow label={"Subtotal (" + itemCount + (itemCount === 1 ? " item)" : " items)")}><MoneyText cents={totals?.subtotalCents} /></SummaryRow>
            <SummaryRow label="Shipping"><MoneyText cents={totals?.shippingCents} /></SummaryRow>
            <SummaryRow label="Tax"><MoneyText cents={totals?.taxCents} /></SummaryRow>
            <hr className="legz-rule" />
            <div className="flex items-baseline justify-between">
              <span className="font-bold">Total</span>
              <MoneyText cents={totals?.totalCents} className="text-[22px] font-bold" />
            </div>
            <p className="text-xs legz-faint">Totals are priced on the server; the order is charged exactly this on Square.</p>
            <p className="text-xs legz-faint">
              {/* TODO(owner): delivery estimate for the cart summary. */}
              Delivery estimate: <Placeholder>DATE — owner sets</Placeholder>
            </p>
            <button type="button" className="legz-btn legz-btn--primary legz-btn--lg legz-btn--block legz-desktop-only" disabled={!totals || busy} aria-busy={busy || undefined} onClick={() => navigate("/checkout")}>
              Checkout
            </button>
            <Link href="/products" className="legz-btn legz-btn--ghost legz-btn--sm legz-btn--block">Continue shopping</Link>
            <TrustBar items={["Square secure checkout", "Card details never touch this site"]} />
          </Tilt>
        </Reveal>
      </div>
    );
  }

  return (
    <StoreLayout cartCount={itemCount || undefined} sticky={showContent && lines.length > 0}>
      <Reveal i={0} as="header">
        <h1 className="legz-h1 legz-gradient-text">Your cart</h1>
      </Reveal>
      {body}
      {showContent && lines.length > 0 && (
        <div className="legz-stickybar">
          <div className="flex flex-col">
            <span className="text-xs legz-faint">Total</span>
            <MoneyText cents={totals?.totalCents} className="font-bold" />
          </div>
          <button type="button" className="legz-btn legz-btn--primary flex-1" disabled={!totals || busy} aria-busy={busy || undefined} onClick={() => navigate("/checkout")}>
            Checkout
          </button>
        </div>
      )}
    </StoreLayout>
  );
}

function SummaryRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between text-sm">
      <span className="legz-muted">{label}</span>
      {children}
    </div>
  );
}

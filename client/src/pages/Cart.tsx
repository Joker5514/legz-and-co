import { trpc } from "@/lib/trpc";
import { Link, useLocation } from "wouter";
import { Loader2, Minus, Plus, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { Reveal } from "@/components/legz/Reveal";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { TeeStage } from "@/components/legz/TeeStage";
import { Tilt } from "@/components/legz/Tilt";
import { TrustBar } from "@/components/legz/TrustBar";
import { customizationSummary } from "./storefront";
import { SignInCta } from "@/components/legz/SignInCta";
import { turnaroundCopy } from "@/lib/shopFacts";

/**
 * Cart (mockup c05). Every amount is integer cents from cart.quote, which
 * prices lines and totals with the same server code orders.create charges.
 */
export default function Cart() {
  const [, navigate] = useLocation();
  const quote = trpc.cart.quote.useQuery(undefined, { retry: false });
  const items = trpc.cart.getItems.useQuery(undefined, { retry: false });
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const customById = new Map((items.data ?? []).map((i: any) => [i.id, customizationSummary(i.customizationData)]));
  const utils = trpc.useUtils();
  const removeItem = trpc.cart.removeItem.useMutation();
  const updateQuantity = trpc.cart.updateQuantity.useMutation();
  const busy = removeItem.isPending || updateQuantity.isPending;

  const refresh = () => Promise.all([utils.cart.quote.invalidate(), utils.cart.getItems.invalidate()]);

  const onRemove = async (cartItemId: number, name: string) => {
    try {
      await removeItem.mutateAsync({ cartItemId });
      toast.success("Removed " + name);
      await refresh();
    } catch {
      toast.error("Couldn't remove that item. Please try again.");
    }
  };

  const onQuantity = async (cartItemId: number, quantity: number) => {
    if (quantity < 1 || quantity > 999) return;
    try {
      await updateQuantity.mutateAsync({ cartItemId, quantity });
      await refresh();
    } catch {
      toast.error("Couldn't update the quantity. Please try again.");
    }
  };

  const q = quote.data;
  const lines = q?.lines ?? [];
  const itemCount = lines.reduce((n, l) => n + l.quantity, 0);
  const totals = q?.totals ?? null;

  let body: React.ReactNode;
  if (quote.isLoading) {
    body = (
      <div className="flex min-h-[40vh] items-center justify-center" role="status">
        <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
        <span className="sr-only">Loading your cart…</span>
      </div>
    );
  } else if (quote.error && !q) {
    const unauth = (quote.error as any)?.data?.code === "UNAUTHORIZED";
    body = (
      <div className="legz-card mt-8">
        {unauth ? (
          <EmptyState title="Sign in to see your cart"
            body="Your cart is saved to your account so your size, color and name choices stay put."
            action={<SignInCta label="Sign in" />} />
        ) : (
          <ErrorState
            title="We couldn't load your cart"
            body="Check your connection and try again. Nothing in your cart has changed."
            onRetry={() => void quote.refetch()}
            retrying={quote.isFetching}
          />
        )}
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
              return (
                <li key={l.cartItemId} className="flex flex-wrap items-center gap-4 py-4 sm:flex-nowrap" style={idx > 0 ? { borderTop: "1px solid var(--line-700)" } : undefined}>
                  <TeeStage size="sm" interactive />
                  <div className="min-w-0 flex-1">
                    <h2 className="line-clamp-2 font-sans text-base font-semibold">{name}</h2>
                    <p className="text-sm legz-muted">
                      <MoneyText cents={l.unitCents} /> each
                    </p>
                    {(customById.get(l.cartItemId) ?? []).length > 0 && (
                      <p className="text-sm legz-muted">{(customById.get(l.cartItemId) ?? []).join(" · ")}</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <div className="legz-qty" role="group" aria-label={"Quantity for " + name}>
                        <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label="Decrease quantity" disabled={busy || l.quantity <= 1} onClick={() => void onQuantity(l.cartItemId, l.quantity - 1)}>
                          <Minus className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <span className="legz-qty__v legz-num" aria-live="polite">{l.quantity}</span>
                        <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label="Increase quantity" disabled={busy || l.quantity >= 999} onClick={() => void onQuantity(l.cartItemId, l.quantity + 1)}>
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                      <button type="button" className="legz-btn legz-btn--sm ml-1 px-3 legz-faint" style={{ background: "transparent" }} disabled={busy} onClick={() => void onRemove(l.cartItemId, name)}>
                        <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove<span className="sr-only"> {name}</span>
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
              <strong style={{ color: "var(--danger)" }}>Can't check out yet:</strong> {q.issue}{/store rules|not confirmed|not available yet/i.test(q.issue) ? "" : " Remove the item to continue."}
            </p>
          )}
          {/* Shipping/tax wording comes only from server/pricing.ts shippingPolicyText() via cart.quote. */}
          {(q?.fulfillmentPolicy ?? q?.shippingPolicy) && (
            <p className="mt-3 rounded-xl px-4 py-3 text-sm text-center" style={{ border: "1px solid var(--gold-700)", background: "oklch(0.755 0.133 86.6 / 7%)", color: "var(--gold-300)" }}>
              {q.fulfillmentPolicy ?? q.shippingPolicy}
            </p>
          )}
          {((q as any)?.checkoutBlockers?.length ?? 0) > 0 && (
            <div className="mt-3 text-sm" role="alert">
              <p className="font-semibold">Checkout is paused:</p>
              <ul className="list-disc pl-5">{(q as any).checkoutBlockers.map((b: string) => <li key={b}>{b}</li>)}</ul>
            </div>
          )}
        </Reveal>

        <Reveal i={2} solid as="aside" className="lg:sticky lg:top-24" aria-label="Order summary">
          {/* Gentle tilt (max 4°) so totals stay easy to read; amounts never animate. */}
          <Tilt max={4} className="legz-card legz-card--raised flex flex-col gap-3">
          <h2 className="legz-h3 legz-z">Order summary</h2>
          <SummaryRow label={"Subtotal (" + itemCount + (itemCount === 1 ? " item)" : " items)")}><MoneyText cents={totals?.subtotalCents} /></SummaryRow>
          <SummaryRow label="Pickup / delivery / shipping"><MoneyText cents={(totals as any)?.fulfillmentCents ?? totals?.shippingCents} /></SummaryRow>
          <SummaryRow label="Tax"><MoneyText cents={totals?.taxCents} /></SummaryRow>
          <hr className="legz-rule" />
          <div className="flex items-baseline justify-between">
            <span className="font-bold">Total</span>
            <MoneyText cents={totals?.totalCents} className="text-[22px] font-bold" />
          </div>
          <p className="text-xs legz-faint">Totals are priced on the server; the order is charged exactly this on Square.</p>
          <p className="text-sm legz-muted">{turnaroundCopy(status.data?.turnaround)} Pickup / delivery / shipping is chosen at checkout, before you pay.</p>
          <button type="button" className="legz-btn legz-btn--primary legz-btn--lg legz-btn--block legz-desktop-only" disabled={!totals} onClick={() => navigate("/checkout")}>
            Checkout
          </button>
          <Link href="/products" className="legz-btn legz-btn--ghost legz-btn--sm legz-btn--block">Continue shopping</Link>
          {/* Only facts that are true today; policy copy waits for the owner. */}
          <TrustBar items={["Square secure checkout", "Card details never touch this site"]} />
        </Tilt>
        </Reveal>
      </div>
    );
  }

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader cartCount={itemCount || undefined} />
      <main className={"mx-auto max-w-[1280px] px-4 pb-16 pt-8 sm:px-10" + (lines.length ? " legz-has-sticky" : "")}>
        <Reveal i={0} as="header">
          <h1 className="legz-h1 legz-gradient-text">Your cart</h1>
        </Reveal>
        {body}
      </main>
      {lines.length > 0 && (
        <div className="legz-stickybar">
          <div className="flex flex-col">
            <span className="text-xs legz-faint">Total</span>
            <MoneyText cents={totals?.totalCents} className="font-bold" />
          </div>
          <button type="button" className="legz-btn legz-btn--primary flex-1" disabled={!totals} onClick={() => navigate("/checkout")}>
            Checkout
          </button>
        </div>
      )}
    </div>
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

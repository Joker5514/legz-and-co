import { Link } from "wouter";
import { Lock, ShoppingBag } from "lucide-react";

/** Compact storefront header for the money path (cart, checkout, confirmation). */
export function StoreHeader({ secure, cartCount }: { secure?: boolean; cartCount?: number }) {
  return (
    <header className="sticky top-0 z-20 border-b" style={{ borderColor: "var(--line-700)", background: "oklch(0.145 0.005 85.9 / 92%)", backdropFilter: "blur(8px)" }}>
      <div className="mx-auto flex h-16 sm:h-[72px] max-w-[1280px] items-center justify-between px-4 sm:px-10">
        <Link href="/" className="flex items-center gap-3 min-h-11" aria-label="Legz & Co. home">
          <img src="/legz-co-logo-dark.png" alt="" className="h-9 sm:h-11 w-auto" />
          <span className="legz-display text-[17px] sm:text-xl" style={{ color: "var(--gold-300)" }}>Legz &amp; Co.</span>
        </Link>
        {secure ? (
          <span className="flex items-center gap-2 text-sm legz-muted">
            <Lock className="h-4 w-4" aria-hidden="true" /> Secure checkout
          </span>
        ) : (
          <nav className="flex items-center gap-1 sm:gap-2" aria-label="Store">
            <Link href="/products" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden sm:inline-flex">Shop</Link>
            <Link href="/track" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11">Track order</Link>
            <Link href="/support" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11">Support</Link>
            <Link href="/reviews" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden md:inline-flex">Reviews</Link>
          <Link href="/cart" className="legz-btn legz-btn--ghost legz-btn--icon relative" aria-label={cartCount ? "Cart, " + cartCount + " items" : "Cart"}>
            <ShoppingBag className="h-5 w-5" aria-hidden="true" />
            {!!cartCount && (
              <span aria-hidden="true" className="absolute -right-1 -top-1 min-w-5 h-5 rounded-full px-1 text-[11px] font-bold leading-5 text-center legz-num" style={{ background: "var(--gold-500)", color: "var(--ink-950)" }}>{cartCount}</span>
            )}
          </Link>
          </nav>
        )}
      </div>
    </header>
  );
}

export default StoreHeader;

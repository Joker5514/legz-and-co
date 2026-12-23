import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Lock, Menu, ShoppingBag, X } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { BRAND } from "@shared/brand";
import { trpc } from "@/lib/trpc";

const NAV = [
  { href: "/products", label: "Shop" },
  { href: "/design-generator", label: "Design with AI" },
  { href: "/reviews", label: "Reviews" },
  { href: "/orders", label: "Track order" },
  { href: "/contact", label: "Contact" },
];

/** Storefront header for shopper pages. */
export function StoreHeader({ secure, cartCount }: { secure?: boolean; cartCount?: number }) {
  const [path] = useLocation();
  const [open, setOpen] = useState(false);
  const { isAuthenticated, loading } = useAuth();
  const items = trpc.cart.getItems.useQuery(undefined, { enabled: isAuthenticated, retry: false });
  const count = cartCount ?? (items.data?.reduce((n, i) => n + i.quantity, 0) || undefined);

  return (
    <header className="sticky top-0 z-20 border-b" style={{ borderColor: "var(--line-700)", background: "oklch(0.145 0.005 85.9 / 92%)", backdropFilter: "blur(8px)" }}>
      <div className="mx-auto flex h-16 sm:h-[72px] max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-10">
        <Link href="/" className="flex items-center gap-3 min-h-11" aria-label={BRAND.name + " home"}>
          <img src={BRAND.logo} alt="" className="h-9 sm:h-11 w-9 sm:w-11 rounded-md" />
          <span className="legz-display text-[17px] sm:text-xl" style={{ color: "var(--gold-300)" }}>{BRAND.name}</span>
        </Link>
        {secure ? (
          <span className="flex items-center gap-2 text-sm legz-muted">
            <Lock className="h-4 w-4" aria-hidden="true" /> Secure checkout
          </span>
        ) : (
          <>
            <nav className="hidden items-center gap-1 lg:flex" aria-label="Primary">
              {NAV.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="legz-btn legz-btn--ghost legz-btn--sm"
                  aria-current={path === item.href || path.startsWith(item.href + "/") ? "page" : undefined}
                  style={path === item.href || path.startsWith(item.href + "/") ? { color: "var(--gold-300)", borderColor: "var(--gold-700)" } : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
            <div className="flex items-center gap-2">
              {!loading && !isAuthenticated && (
                <a href={getLoginUrl()} className="legz-btn legz-btn--ghost legz-btn--sm hidden sm:inline-flex">Sign in</a>
              )}
              {isAuthenticated && (
                <Link href="/dashboard" className="legz-btn legz-btn--ghost legz-btn--sm hidden sm:inline-flex">Account</Link>
              )}
              <Link href="/cart" className="legz-btn legz-btn--ghost legz-btn--icon relative" aria-label={count ? "Cart, " + count + " items" : "Cart"}>
                <ShoppingBag className="h-5 w-5" aria-hidden="true" />
                {!!count && (
                  <span aria-hidden="true" className="absolute -right-1 -top-1 min-w-5 h-5 rounded-full px-1 text-[11px] font-bold leading-5 text-center legz-num" style={{ background: "var(--gold-500)", color: "var(--ink-950)" }}>{count}</span>
                )}
              </Link>
              <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon lg:hidden" aria-expanded={open} aria-controls="store-menu" aria-label={open ? "Close menu" : "Open menu"} onClick={() => setOpen((v) => !v)}>
                {open ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
              </button>
            </div>
          </>
        )}
      </div>
      {open && !secure && (
        <nav id="store-menu" className="border-t px-4 py-3 lg:hidden" style={{ borderColor: "var(--line-700)" }} aria-label="Mobile">
          <ul className="flex flex-col gap-1">
            {NAV.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className="flex min-h-11 items-center px-2" onClick={() => setOpen(false)}>{item.label}</Link>
              </li>
            ))}
            {!isAuthenticated && (
              <li><a href={getLoginUrl()} className="flex min-h-11 items-center px-2">Sign in</a></li>
            )}
          </ul>
        </nav>
      )}
    </header>
  );
}

export default StoreHeader;

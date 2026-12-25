import { Link } from "wouter";
import { Lock, ShoppingBag } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { BrandName } from "./BrandName";

/** Compact storefront header for the money path (cart, checkout, confirmation). */
export function StoreHeader({ secure, cartCount }: { secure?: boolean; cartCount?: number }) {
  const modules = trpc.plugins.publicModules.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const blogVisible = !!modules.data?.modules.find((m) => m.id === "blog")?.visible;
  return (
    <header className="sticky top-0 z-20 border-b" style={{ borderColor: "var(--line-700)", background: "oklch(0.145 0.005 85.9 / 92%)", backdropFilter: "blur(8px)" }}>
      <div className="mx-auto flex h-16 sm:h-[72px] max-w-[1280px] items-center justify-between px-4 sm:px-10">
        <Link href="/" className="flex shrink-0 items-center gap-2 sm:gap-3 min-h-11" aria-label="Legz & Co. home">
          <img src="/legz-co-logo-dark.png" alt="" className="h-9 sm:h-11 w-auto shrink-0" />
          <span className="legz-display whitespace-nowrap text-[17px] sm:text-xl" style={{ color: "var(--gold-300)" }}><BrandName /></span>
        </Link>
        {secure ? (
          <span className="flex items-center gap-2 text-sm legz-muted">
            <Lock className="h-4 w-4" aria-hidden="true" /> Secure checkout
          </span>
        ) : (
          <nav className="flex shrink-0 items-center gap-1 sm:gap-2" aria-label="Store">
            <Link href="/products" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden sm:inline-flex">Shop</Link>
            <Link href="/track" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 px-3 sm:px-4" aria-label="Track order"><span className="sm:hidden">Track</span><span className="hidden sm:inline">Track order</span></Link>
            <Link href="/support" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden min-[480px]:inline-flex">Support</Link>
            <Link href="/reviews" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden md:inline-flex">Reviews</Link>
            <Link href="/about" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden md:inline-flex">Meet the Owner</Link>
            {blogVisible && <Link href="/blog" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden md:inline-flex">Blog</Link>}
          <Link href="/cart" className="legz-btn legz-btn--ghost legz-btn--icon relative shrink-0" aria-label={cartCount ? "Cart, " + cartCount + " items" : "Cart"}>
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

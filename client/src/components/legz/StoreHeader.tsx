import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { Lock, Menu, ShoppingBag, X } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { useBrandLogo } from "./AppearanceProvider";

/** Compact storefront header for the money path (cart, checkout, confirmation). */
export function StoreHeader({ secure, cartCount }: { secure?: boolean; cartCount?: number }) {
  const logoSrc = useBrandLogo();
  const modules = trpc.plugins.publicModules.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const blogVisible = !!modules.data?.modules.find((m) => m.id === "blog")?.visible;
  const [menuOpen, setMenuOpen] = useState(false);
  const [location] = useLocation();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement>(null);

  // Close on navigation; Esc closes and returns focus to the button.
  useEffect(() => { setMenuOpen(false); }, [location]);
  useEffect(() => {
    if (!menuOpen) return;
    menuRef.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  const links: Array<[string, string]> = [
    ["/shop", "Shop"],
    ["/products", "All products"],
    ["/new-releases", "New Releases"],
    ["/custom-shirts", "Custom Shirts"],
    ["/design-studio", "Design Studio"],
    ["/track", "Track order"],
    ["/support", "Support"],
    ["/reviews", "Reviews"],
    ["/about", "Meet the Owner"],
    ...(blogVisible ? [["/blog", "Blog"] as [string, string]] : []),
    ["/cart", "Cart"],
  ];

  return (
    <header className="sticky top-0 z-20 border-b" style={{ borderColor: "var(--line-700)", background: "oklch(0.145 0.005 85.9 / 92%)", backdropFilter: "blur(8px)" }}>
      <div className="mx-auto flex h-16 sm:h-[72px] max-w-[1280px] items-center justify-between gap-1 px-3 sm:px-10">
        <Link href="/" className="flex min-w-0 shrink items-center gap-2 sm:gap-3 min-h-11" aria-label="Legz & Co. home">
          <img src={logoSrc} alt="" className="h-10 sm:h-12 w-auto shrink-0" />
        </Link>
        {secure ? (
          <span className="flex items-center gap-2 text-sm legz-muted">
            <Lock className="h-4 w-4" aria-hidden="true" /> Secure checkout
          </span>
        ) : (
          <nav className="flex shrink-0 items-center gap-1 sm:gap-2" aria-label="Store">
            <Link href="/shop" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden sm:inline-flex">Shop</Link>
            <Link href="/new-releases" className="legz-btn legz-btn--ghost legz-btn--sm min-h-11 hidden lg:inline-flex">New Releases</Link>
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
            <button
              ref={menuButtonRef}
              type="button"
              className="legz-btn legz-btn--ghost legz-btn--icon shrink-0 md:hidden"
              aria-expanded={menuOpen}
              aria-controls="store-mobile-menu"
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              onClick={() => setMenuOpen((v) => !v)}
            >
              {menuOpen ? <X className="h-5 w-5" aria-hidden="true" /> : <Menu className="h-5 w-5" aria-hidden="true" />}
            </button>
          </nav>
        )}
      </div>
      {!secure && menuOpen && (
        <nav
          ref={menuRef}
          id="store-mobile-menu"
          aria-label="Store menu"
          className="absolute inset-x-0 top-full max-h-[calc(100dvh-4rem)] overflow-y-auto border-b px-3 py-2 md:hidden"
          style={{ borderColor: "var(--line-700)", background: "#14100a" }}
        >
          <ul className="mx-auto max-w-[1280px]">
            {links.map(([href, label]) => (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={location === href ? "page" : undefined}
                  className="legz-muted flex min-h-11 items-center rounded-md px-3 text-base font-medium hover:text-[var(--gold-300)] focus-visible:outline-2"
                  onClick={() => setMenuOpen(false)}
                >
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}

export default StoreHeader;

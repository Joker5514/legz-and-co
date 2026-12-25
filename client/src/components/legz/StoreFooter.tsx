import { Link } from "wouter";

/**
 * Shared storefront footer for marketing/sub pages (Custom Shirts, Design
 * Studio). Mirrors the Home footer links/copy without touching Home.
 */
export function StoreFooter() {
  const linkClass = "inline-flex min-h-11 items-center legz-muted hover:underline";
  return (
    <footer
      className="border-t bg-black/40"
      style={{ borderColor: "var(--line-700)" }}
    >
      <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-10">
        <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
          <nav aria-label="Shop">
            <h2 className="legz-display mb-2 text-base">Shop</h2>
            <ul className="text-sm">
              <li><Link href="/products" className={linkClass}>Products</Link></li>
              <li><Link href="/custom-shirts" className={linkClass}>Custom shirts</Link></li>
              <li><Link href="/reviews" className={linkClass}>Reviews</Link></li>
            </ul>
          </nav>
          <nav aria-label="Design">
            <h2 className="legz-display mb-2 text-base">Design</h2>
            <ul className="text-sm">
              <li><Link href="/design-studio" className={linkClass}>Design Studio</Link></li>
              <li><Link href="/customize" className={linkClass}>Customize a product</Link></li>
            </ul>
          </nav>
          <nav aria-label="Support">
            <h2 className="legz-display mb-2 text-base">Support</h2>
            <ul className="text-sm">
              <li><Link href="/support" className={linkClass}>Help Center</Link></li>
              <li><Link href="/support" className={linkClass}>Contact</Link></li>
              <li><Link href="/track" className={linkClass}>Track order</Link></li>
            </ul>
          </nav>
          <nav aria-label="Your orders">
            <h2 className="legz-display mb-2 text-base">Your orders</h2>
            <ul className="text-sm">
              <li><Link href="/orders" className={linkClass}>My orders</Link></li>
              <li><Link href="/cart" className={linkClass}>Cart</Link></li>
            </ul>
          </nav>
        </div>
        <div
          className="mt-8 border-t pt-8 text-center text-sm legz-muted"
          style={{ borderColor: "var(--line-700)" }}
        >
          <img
            src="/legz-co-logo-dark.png"
            alt="Legz and Co"
            className="mx-auto mb-4 h-16 w-auto"
          />
          <p>Custom Apparel &amp; Design</p>
          <p className="mt-1">&copy; 2026 Legz and Co. All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

export default StoreFooter;

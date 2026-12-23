import { Link } from "wouter";
import { BRAND } from "@shared/brand";

/** Shopper footer. Only links to pages that exist; no invented contact details. */
export function StoreFooter() {
  return (
    <footer className="mt-12 border-t py-8 text-[13px] legz-faint" style={{ borderColor: "var(--line-700)" }}>
      <div className="mx-auto flex max-w-[1280px] flex-col gap-4 px-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:px-10">
        <span className="inline-flex items-center gap-2">
          <img src={BRAND.logo} alt="" className="h-8 w-8 rounded-md" />
          {BRAND.name} · Custom apparel &amp; design · Mobile, Alabama
        </span>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-2">
          <Link href="/products" className="legz-link inline-flex min-h-11 items-center">Shop</Link>
          <Link href="/contact" className="legz-link inline-flex min-h-11 items-center">Contact</Link>
          <Link href="/policies" className="legz-link inline-flex min-h-11 items-center">Policies</Link>
          <Link href="/reviews" className="legz-link inline-flex min-h-11 items-center">Reviews</Link>
          <Link href="/orders" className="legz-link inline-flex min-h-11 items-center">Track order</Link>
        </nav>
      </div>
    </footer>
  );
}

export default StoreFooter;

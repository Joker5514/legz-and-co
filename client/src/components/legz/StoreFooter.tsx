import { Link } from "wouter";
import { BrandName, GoldLegzText } from "./BrandName";

/**
 * Storefront footer with the subpage link map.
 *
 * Single source for footer navigation so every subpage (blog today, the
 * About / Shop / Custom Shirts / FAQ / Policies / Sourcing pages as they
 * land) points at the same routes. Some hrefs are routes other lanes are
 * adding (/about, /shop, /custom-shirts, /faq, /policies, /sourcing);
 * /design-studio, /blog, /help and /contact already exist in App.tsx.
 * The blog link is unconditional on purpose: /blog itself renders the
 * honest "isn't switched on yet" state when the blog module is not AUTO,
 * so the footer never promises posts that are not there.
 */
export const FOOTER_LINK_GROUPS: ReadonlyArray<{
  heading: string;
  links: ReadonlyArray<{ label: string; href: string }>;
}> = [
  {
    heading: "Shop",
    links: [
      { label: "Shop", href: "/shop" },
      { label: "Custom Shirts", href: "/custom-shirts" },
      { label: "Design Studio", href: "/design-studio" },
    ],
  },
  {
    heading: "Legz & Co.",
    links: [
      { label: "About / Meet Owner", href: "/about" },
      { label: "Blog", href: "/blog" },
      { label: "Sourcing", href: "/sourcing" },
    ],
  },
  {
    heading: "Help",
    links: [
      { label: "Help", href: "/help" },
      { label: "FAQ", href: "/faq" },
      { label: "Contact", href: "/contact" },
      { label: "Policies", href: "/policies" },
    ],
  },
];

export function StoreFooter() {
  return (
    <footer
      className="legz-scope border-t"
      style={{ borderColor: "var(--line-700)", background: "var(--ink-950)" }}
    >
      <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-10">
        <Link
          href="/"
          className="inline-flex min-h-11 items-center gap-3"
          aria-label="Legz & Co. home"
        >
          <img src="/legz-co-logo-dark.png" alt="" className="h-10 w-auto shrink-0" />
          <span className="legz-display text-lg" style={{ color: "var(--gold-300)" }}>
            <BrandName />
          </span>
        </Link>

        <nav
          aria-label="Footer"
          className="mt-6 grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-3"
        >
          {FOOTER_LINK_GROUPS.map((group) => (
            <div key={group.heading} className="min-w-0">
              <h2 className="legz-eyebrow"><GoldLegzText text={group.heading} /></h2>
              <ul className="mt-2">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className="legz-muted flex min-h-11 items-center text-sm break-words hover:text-[var(--gold-300)] hover:underline hover:underline-offset-4"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <div
          className="mt-8 border-t pt-6 text-sm legz-faint"
          style={{ borderColor: "var(--line-700)" }}
        >
          <p>&copy; {new Date().getFullYear()} <BrandName /> All rights reserved.</p>
        </div>
      </div>
    </footer>
  );
}

export default StoreFooter;

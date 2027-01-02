import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { BrandName, GoldLegzText } from "./BrandName";
import { InstallAppButton } from "@/components/InstallAppButton";
import { useBrandLogo } from "./AppearanceProvider";

/**
 * Storefront footer with the subpage link map.
 *
 * Single source for footer navigation so every subpage (blog today, the
 * About / Shop / Custom Shirts / FAQ / Policies / Sourcing pages as they
 * land) points at the same routes. Some hrefs are routes other lanes are
 * adding (/about, /shop, /custom-shirts, /faq, /policies, /sourcing);
 * /design-studio, /blog, /help and /contact already exist in App.tsx.
 * The blog link follows the same gate as the header: it renders only
 * when the blog module is AUTO + configured (plugins.publicModules).
 * OFF/DRAFT = invisible on every customer surface, footer included;
 * /blog itself still renders the honest not-switched-on state for
 * anyone who lands there directly.
 */
export const FOOTER_LINK_GROUPS: ReadonlyArray<{
  heading: string;
  links: ReadonlyArray<{ label: string; href: string }>;
}> = [
  {
    heading: "Shop",
    links: [
      { label: "Shop", href: "/shop" },
      { label: "New Releases", href: "/new-releases" },
      { label: "Custom Shirts", href: "/custom-shirts" },
      { label: "Design Studio", href: "/design-studio" },
      { label: "Virtual Try-On", href: "/try-on" },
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

/** Footer groups for a given blog visibility (OFF/DRAFT hides Blog). */
export function footerLinkGroups(blogVisible: boolean, tryOnVisible = false) {
  return FOOTER_LINK_GROUPS.map((group) => ({
    ...group,
    links: group.links.filter((link) => (blogVisible || link.href !== "/blog") && (tryOnVisible || link.href !== "/try-on")),
  }));
}

export function StoreFooter() {
  const logoSrc = useBrandLogo();
  const modules = trpc.plugins.publicModules.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const blogVisible = !!modules.data?.modules.find((m) => m.id === "blog")?.visible;
  const tryOnVisible = !!modules.data?.modules.find((m) => m.id === "virtual_try_on")?.visible;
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
          <img src={logoSrc} alt="" className="h-12 w-auto shrink-0" />
        </Link>

        <nav
          aria-label="Footer"
          className="mt-6 grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-3"
        >
          {footerLinkGroups(blogVisible, tryOnVisible).map((group) => (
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

        <InstallAppButton className="mt-8 max-w-sm" />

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

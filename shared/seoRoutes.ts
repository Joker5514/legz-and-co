/**
 * Single source of truth for which routes are public/indexable.
 *
 * Consumed by the server sitemap/robots handlers (server/seo.ts) and
 * cross-checked against the client's per-route metadata
 * (client/src/lib/pageMeta.ts) in pageMeta.test.ts, so the sitemap can
 * never drift from the robots meta the pages themselves emit.
 * Dynamic public routes (/products/:id, /blog/:slug) are added by the
 * sitemap handler only for active products / published posts on a
 * visible blog — never for drafts, inactive items, or private routes.
 */

/** Exact static routes that are indexable landing pages. */
export const PUBLIC_STATIC_PATHS = [
  "/",
  "/shop",
  "/new-releases",
  "/products",
  "/sourcing",
  "/custom-shirts",
  "/design-studio",
  "/design-generator",
  "/customize",
  "/ai-assistant",
  "/about",
  "/blog",
  "/reviews",
  "/help",
  "/faq",
  "/contact",
  "/policies",
  "/support",
] as const;

/**
 * Path prefixes crawlers should not fetch at all: account, transactional,
 * owner/admin, not-switched-on modules, and the API. These pages also emit
 * `noindex` meta for direct visits; robots.txt keeps crawlers out entirely.
 */
export const ROBOTS_DISALLOW_PATHS = [
  "/admin",
  "/owner",
  "/api/",
  "/cart",
  "/checkout",
  "/orders",
  "/order-confirmation",
  "/track",
  "/profile",
  "/dashboard",
  "/wishlist",
  "/loyalty",
  "/referral",
  "/spinner",
  "/404",
] as const;

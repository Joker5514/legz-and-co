/**
 * Per-route document metadata (title, description, canonical, Open Graph,
 * Twitter card, robots) for the SPA.
 *
 * The static index.html only carries the home-page defaults, so without this
 * every subpage shared one title/description and had no canonical at all.
 * Canonical/OG URLs are built from the serving origin at runtime — the
 * production domain is not hard-coded here, so staging/preview deploys never
 * claim to be the canonical site. Account, checkout, owner and admin routes
 * are noindex: they are private or transactional, not landing pages.
 */

export type PageMeta = {
  title: string;
  description: string;
  /** Path used for the canonical URL (defaults to the visited path). */
  canonicalPath?: string;
  noindex?: boolean;
  /** Open Graph type; dynamic product/blog pages override the default. */
  ogType?: "website" | "product" | "article";
  /** Absolute or root-relative image for og:image (validated on resolve). */
  imageUrl?: string | null;
  imageAlt?: string;
  /** ISO timestamp, emitted as article:published_time for blog posts. */
  publishedAt?: string | null;
};

const BRAND = "Legz & Co.";
const OG_IMAGE_PATH = "/og-image.jpg";
export const OG_IMAGE_ALT = "Legz & Co. — Custom Apparel & Design, Wear Your Identity";

/** Exact-path metadata. Dynamic routes are matched by prefix below. */
export const PAGE_META: Record<string, PageMeta> = {
  "/": {
    title: "Legz and Co — Wear Your Identity",
    description:
      "Custom apparel & design, made to order in Theodore, Alabama. Describe it, generate it, wear it — pressed for the few.",
  },
  "/shop": {
    title: `Shop | ${BRAND}`,
    description:
      "Shop made-to-order custom apparel from Legz & Co. — handmade care, personalization checked before printing.",
  },
  "/new-releases": {
    title: `New Releases | ${BRAND}`,
    description:
      "The newest Legz & Co. drop — 39 made-to-order 2027 tees, grouped in premium collections.",
  },
  "/products": {
    title: `Shop All Products | ${BRAND}`,
    description:
      "Browse custom apparel made to order by Legz & Co. Pick a piece, choose your size and color, and make it yours.",
  },
  "/sourcing": {
    title: `Our Sourcing | ${BRAND}`,
    description:
      "How Legz & Co. sources blanks and materials — the standards behind every made-to-order piece from our small, owner-led shop.",
  },
  "/custom-shirts": {
    title: `Custom Shirts | ${BRAND}`,
    description:
      "Custom shirts made personal by Legz & Co. — your words, name and design, confirmed for exact spelling and placement before printing.",
  },
  "/design-studio": {
    title: `Design Studio | ${BRAND}`,
    description:
      "Plan a shirt that's unmistakably yours in the Legz & Co. Design Studio — describe your idea and shape it with the shop.",
  },
  "/design-generator": {
    title: `AI Design Generator | ${BRAND}`,
    description:
      "Create unique custom apparel designs powered by AI. Describe your vision and watch Legz & Co. bring it to life.",
  },
  "/customize": {
    title: `Customize Your Apparel | ${BRAND}`,
    description:
      "Design your custom apparel with Legz & Co. — customize colors, add text, and upload images to create your unique design.",
  },
  "/ai-assistant": {
    title: `AI Assistant | ${BRAND}`,
    description:
      "Ask the Legz & Co. AI assistant about custom apparel, designs, sizing and ordering.",
  },
  "/about": {
    title: `About / Meet the Owner | ${BRAND}`,
    description:
      "Meet Heather, founder and owner of Legz & Co. Custom Apparel & Design — personal service and careful, made-to-order work.",
  },
  "/blog": {
    title: `Blog | ${BRAND}`,
    description:
      "News and notes from the Legz & Co. shop — posted only when there is something worth sharing.",
  },
  "/reviews": {
    title: `Reviews | ${BRAND}`,
    description:
      "Every Legz & Co. review is from a verified delivered order and approved by the owner — no fake reviews, ever.",
  },
  "/help": {
    title: `Help | ${BRAND}`,
    description:
      "Real answers about ordering, pickup, delivery, and custom pieces — plus a direct line to the shop when you need a person.",
  },
  "/faq": {
    title: `FAQ | ${BRAND}`,
    description:
      "Turnaround, pickup, local delivery, rush orders, and personalization — straight answers from Legz & Co.",
  },
  "/contact": {
    title: `Contact | ${BRAND}`,
    description:
      "Questions about an order, a custom idea, sizing, or timing? Contact the Legz & Co. shop in Theodore, Alabama.",
  },
  "/policies": {
    title: `Shop Policies | ${BRAND}`,
    description:
      "How pickup, delivery, timing, and custom details work at Legz & Co. — stated plainly, including privacy and terms.",
  },
  "/support": {
    title: `Support | ${BRAND}`,
    description:
      "Support from Legz & Co. — help, FAQ, contact and policies, plus a direct line to talk to the store.",
  },
  "/track": {
    title: `Track Your Order | ${BRAND}`,
    description:
      "Track your Legz & Co. order with the order number from your confirmation — no account needed.",
    noindex: true,
  },
  // Transactional / account — real pages, not landing pages.
  "/cart": { title: `Your Cart | ${BRAND}`, description: "Your Legz & Co. cart.", noindex: true },
  "/checkout": { title: `Checkout | ${BRAND}`, description: "Secure checkout for your Legz & Co. order.", noindex: true },
  "/order-confirmation": { title: `Order Confirmation | ${BRAND}`, description: "Your Legz & Co. order confirmation.", noindex: true },
  "/orders": { title: `My Orders | ${BRAND}`, description: "Your Legz & Co. orders.", noindex: true },
  "/profile": { title: `My Profile | ${BRAND}`, description: "Your Legz & Co. profile.", noindex: true },
  "/dashboard": { title: `Your Account | ${BRAND}`, description: "Your Legz & Co. account — orders, cart and wishlist.", noindex: true },
  "/wishlist": { title: `My Wishlist | ${BRAND}`, description: "Your Legz & Co. wishlist.", noindex: true },
  // Not switched on yet — keep thin placeholder states out of the index.
  "/loyalty": { title: `Loyalty Rewards | ${BRAND}`, description: "Legz & Co. loyalty rewards.", noindex: true },
  "/referral": { title: `Referrals | ${BRAND}`, description: "Legz & Co. referrals.", noindex: true },
  "/referral/dashboard": { title: `Referral Dashboard | ${BRAND}`, description: "Your Legz & Co. referrals.", noindex: true },
  "/spinner": { title: `Spinner | ${BRAND}`, description: "Legz & Co. spinner.", noindex: true },
  "/404": {
    title: `Page Not Found | ${BRAND}`,
    description: "That page isn't here. Search the Legz & Co. shop or check your orders.",
    noindex: true,
  },
};

/** Prefix metadata for dynamic routes, longest prefix first. */
const PREFIX_META: Array<[string, PageMeta]> = [
  ["/products/", { title: `Product | ${BRAND}`, description: "A made-to-order piece from Legz & Co. — choose your size and color, add your name, and make it yours." }],
  ["/blog/", { title: `Blog Post | ${BRAND}`, description: "News and notes from the Legz & Co. shop." }],
  ["/customize/", { title: `Customize Your Apparel | ${BRAND}`, description: "Design your custom apparel with Legz & Co. — customize colors, add text, and upload images to create your unique design." }],
  ["/orders/", { title: `Order Details | ${BRAND}`, description: "Your Legz & Co. order details.", noindex: true }],
  ["/order-confirmation/", { title: `Order Confirmation | ${BRAND}`, description: "Your Legz & Co. order confirmation.", noindex: true }],
  ["/owner", { title: `Owner | ${BRAND}`, description: "Legz & Co. owner tools.", noindex: true }],
  ["/owner/sell", { title: `Sell in person | ${BRAND}`, description: "Legz & Co. in-person sales.", noindex: true }],
  ["/admin", { title: `Admin | ${BRAND}`, description: "Legz & Co. admin.", noindex: true }],
];

export function normalizePath(path: string): string {
  const clean = (path || "/").split(/[?#]/)[0] || "/";
  return clean.length > 1 ? clean.replace(/\/+$/, "") : clean;
}

export function metaForPath(path: string): PageMeta {
  const clean = normalizePath(path);
  if (PAGE_META[clean]) return PAGE_META[clean];
  for (const [prefix, meta] of PREFIX_META) {
    if (clean.startsWith(prefix)) return meta;
  }
  return PAGE_META["/404"];
}

/** Collapse whitespace/markup to plain text suitable for a meta description. */
export function cleanMetaText(value: string | null | undefined): string {
  return String(value ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Truncate at a word boundary so search snippets don't end mid-word. */
export function truncateMetaText(value: string, max = 160): string {
  const clean = cleanMetaText(value);
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const boundary = cut.lastIndexOf(" ");
  return (boundary > max * 0.6 ? cut.slice(0, boundary) : cut).trimEnd() + "…";
}

/**
 * Dynamic metadata for one product. Only active products are indexable:
 * an inactive/archived product reachable by direct link must not be
 * indexed or shared as if it were for sale.
 */
export function productPageMeta(product: {
  name?: string | null;
  description?: string | null;
  category?: string | null;
  imageUrl?: string | null;
  status?: string | null;
}): PageMeta {
  const name = cleanMetaText(product.name) || "Product";
  const description = truncateMetaText(
    product.description ||
      `${name}${product.category ? ` (${cleanMetaText(product.category)})` : ""} — made to order by ${BRAND} Choose your size and color and make it yours.`,
  );
  return {
    title: `${name} | ${BRAND}`,
    description,
    ogType: "product",
    imageUrl: product.imageUrl ?? null,
    imageAlt: name,
    noindex: !!product.status && product.status !== "active",
  };
}

/**
 * Metadata for a staging-preview product (/products/preview-<slug>).
 * The design is real but not orderable yet, so the page carries its own
 * title/description/image and canonical preview URL while staying
 * noindex until it goes live as a real product. (Before this, the
 * preview slug was parseInt-ed to NaN, the meta effect never matched,
 * and all 67 previews shared the generic indexable product meta with
 * no product title or image.)
 */
export function previewProductMeta(product: {
  name?: string | null;
  description?: string | null;
  category?: string | null;
  imageUrl?: string | null;
}): PageMeta {
  return { ...productPageMeta({ ...product, status: "staging" }), noindex: true };
}

/** Dynamic metadata for one published blog post (article OG type). */
export function blogPostPageMeta(post: {
  title?: string | null;
  excerpt?: string | null;
  body?: string | null;
  publishedAt?: string | Date | null;
}): PageMeta {
  const title = cleanMetaText(post.title) || "Blog Post";
  const published = post.publishedAt ? new Date(post.publishedAt) : null;
  return {
    title: `${title} | ${BRAND}`,
    description: truncateMetaText(
      post.excerpt || post.body || "News and notes from the Legz & Co. shop.",
    ),
    ogType: "article",
    publishedAt:
      published && !Number.isNaN(published.getTime()) ? published.toISOString() : null,
  };
}

/**
 * Metadata for a dynamic page whose content turned out not to be public
 * (blog switched off, post unpublished, product missing): keep the route's
 * title but force noindex so thin/unavailable states stay out of the index.
 */
export function unavailablePageMeta(path: string): PageMeta {
  return { ...metaForPath(path), ogType: "website", imageUrl: null, publishedAt: null, noindex: true };
}

export type ResolvedMeta = PageMeta & {
  canonicalUrl: string;
  ogImageUrl: string;
  robots: string;
};

/** Only http(s) absolute or root-relative images may become og:image. */
function resolveOgImage(imageUrl: string | null | undefined, base: string): string {
  const raw = String(imageUrl ?? "").trim();
  if (/^https?:\/\/[^\s"'<>]+$/i.test(raw)) return raw;
  if (/^\/(?!\/)[^\s"'<>]*$/.test(raw)) return base + raw;
  return base + OG_IMAGE_PATH;
}

export function resolveMeta(path: string, origin: string, override?: PageMeta): ResolvedMeta {
  const meta = override ?? metaForPath(path);
  const canonicalPath = meta.canonicalPath ?? normalizePath(path);
  const base = origin.replace(/\/+$/, "");
  return {
    ...meta,
    canonicalUrl: base + canonicalPath,
    ogImageUrl: resolveOgImage(meta.imageUrl, base),
    robots: meta.noindex ? "noindex, nofollow" : "index, follow",
  };
}

function upsertMeta(doc: Document, selector: string, create: () => HTMLMetaElement, content: string) {
  let el = doc.head.querySelector<HTMLMetaElement>(selector);
  if (!el) {
    el = create();
    doc.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/**
 * Apply the resolved metadata to a document (the live one in the browser).
 * Dynamic pages pass an override (productPageMeta/blogPostPageMeta/
 * unavailablePageMeta) once their data loads; route changes re-apply the
 * static meta first, so no stale product/article tags survive navigation.
 */
export function applyPageMeta(
  doc: Document,
  path: string,
  origin: string,
  override?: PageMeta,
): ResolvedMeta {
  const meta = resolveMeta(path, origin, override);
  doc.title = meta.title;
  const byName = (name: string) => () => {
    const el = doc.createElement("meta");
    el.setAttribute("name", name);
    return el;
  };
  const byProperty = (property: string) => () => {
    const el = doc.createElement("meta");
    el.setAttribute("property", property);
    return el;
  };
  upsertMeta(doc, 'meta[name="description"]', byName("description"), meta.description);
  upsertMeta(doc, 'meta[name="robots"]', byName("robots"), meta.robots);
  upsertMeta(doc, 'meta[property="og:title"]', byProperty("og:title"), meta.title);
  upsertMeta(doc, 'meta[property="og:description"]', byProperty("og:description"), meta.description);
  upsertMeta(doc, 'meta[property="og:type"]', byProperty("og:type"), meta.ogType ?? "website");
  upsertMeta(doc, 'meta[property="og:site_name"]', byProperty("og:site_name"), BRAND);
  upsertMeta(doc, 'meta[property="og:url"]', byProperty("og:url"), meta.canonicalUrl);
  upsertMeta(doc, 'meta[property="og:image"]', byProperty("og:image"), meta.ogImageUrl);
  upsertMeta(doc, 'meta[property="og:image:alt"]', byProperty("og:image:alt"), meta.imageAlt || OG_IMAGE_ALT);
  // article:published_time belongs only to blog posts; remove it elsewhere
  // so navigating post -> shop never leaves a stale article tag behind.
  if (meta.ogType === "article" && meta.publishedAt) {
    upsertMeta(
      doc,
      'meta[property="article:published_time"]',
      byProperty("article:published_time"),
      meta.publishedAt,
    );
  } else {
    doc.head.querySelector('meta[property="article:published_time"]')?.remove();
  }
  upsertMeta(doc, 'meta[name="twitter:card"]', byName("twitter:card"), "summary_large_image");
  upsertMeta(doc, 'meta[name="twitter:title"]', byName("twitter:title"), meta.title);
  upsertMeta(doc, 'meta[name="twitter:description"]', byName("twitter:description"), meta.description);
  upsertMeta(doc, 'meta[name="twitter:image"]', byName("twitter:image"), meta.ogImageUrl);
  upsertMeta(doc, 'meta[name="twitter:image:alt"]', byName("twitter:image:alt"), meta.imageAlt || OG_IMAGE_ALT);

  let canonical = doc.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!canonical) {
    canonical = doc.createElement("link");
    canonical.setAttribute("rel", "canonical");
    doc.head.appendChild(canonical);
  }
  canonical.setAttribute("href", meta.canonicalUrl);
  return meta;
}

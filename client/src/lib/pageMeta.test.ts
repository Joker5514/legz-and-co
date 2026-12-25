import { describe, expect, it } from "vitest";
import {
  PAGE_META,
  blogPostPageMeta,
  metaForPath,
  normalizePath,
  productPageMeta,
  resolveMeta,
  truncateMetaText,
  unavailablePageMeta,
} from "./pageMeta";
import { PUBLIC_STATIC_PATHS, ROBOTS_DISALLOW_PATHS } from "@shared/seoRoutes";

// Every route declared in App.tsx (dynamic segments given a sample value).
const APP_ROUTES = [
  "/", "/shop", "/sourcing", "/products", "/products/1", "/cart", "/checkout",
  "/order-confirmation/1", "/order-confirmation", "/orders", "/orders/1",
  "/track", "/profile", "/dashboard", "/wishlist", "/support", "/help",
  "/faq", "/contact", "/policies", "/reviews", "/blog/a-post", "/blog",
  "/about", "/customize/1", "/customize", "/design-generator",
  "/design-studio", "/custom-shirts", "/ai-assistant", "/loyalty",
  "/referral", "/referral/dashboard", "/spinner", "/owner",
  "/owner/products", "/owner/switch", "/owner/appearance",
  "/owner/orders/1", "/admin/command-center", "/admin/kill-switches",
  "/admin/modules", "/admin", "/admin/orders", "/admin/customers",
  "/admin/fulfillment", "/admin/audit-logs", "/404",
];

describe("page metadata", () => {
  it("gives every App route its own title and description (no 404 fallback)", () => {
    for (const route of APP_ROUTES) {
      const meta = metaForPath(route);
      expect(meta.title, route).toBeTruthy();
      expect(meta.description, route).toBeTruthy();
      if (route !== "/404") expect(meta.title, route).not.toContain("Page Not Found");
    }
  });

  it("keeps public subpage titles and descriptions unique", () => {
    const pub = ["/", "/shop", "/products", "/sourcing", "/custom-shirts",
      "/design-studio", "/about", "/blog", "/reviews", "/help", "/faq",
      "/contact", "/policies", "/support"];
    const titles = pub.map((p) => metaForPath(p).title);
    const descs = pub.map((p) => metaForPath(p).description);
    expect(new Set(titles).size).toBe(pub.length);
    expect(new Set(descs).size).toBe(pub.length);
    for (const d of descs) expect(d.length).toBeLessThanOrEqual(170);
  });

  it("noindexes private/transactional routes and indexes public ones", () => {
    for (const p of ["/cart", "/checkout", "/orders", "/orders/1", "/profile",
      "/dashboard", "/wishlist", "/owner", "/owner/products", "/admin",
      "/admin/orders", "/loyalty", "/spinner", "/404", "/no-such-page"]) {
      expect(resolveMeta(p, "https://example.test").robots, p).toContain("noindex");
    }
    for (const p of ["/", "/shop", "/about", "/faq", "/blog", "/blog/a-post", "/products/1"]) {
      expect(resolveMeta(p, "https://example.test").robots, p).toBe("index, follow");
    }
  });

  it("builds absolute canonical and OG image URLs from the serving origin", () => {
    const m = resolveMeta("/faq/", "https://example.test/");
    expect(m.canonicalUrl).toBe("https://example.test/faq");
    expect(m.ogImageUrl).toBe("https://example.test/og-image.jpg");
    expect(resolveMeta("/", "https://example.test").canonicalUrl).toBe("https://example.test/");
    // Query strings never leak into the canonical.
    expect(resolveMeta("/products?q=hoodie", "https://example.test").canonicalUrl)
      .toBe("https://example.test/products");
  });

  it("normalizes paths and falls back to the 404 meta for unknown routes", () => {
    expect(normalizePath("/shop/")).toBe("/shop");
    expect(normalizePath("/")).toBe("/");
    expect(metaForPath("/definitely-not-a-page").title).toContain("Page Not Found");
  });
  it("sitemap static routes match the indexable page meta exactly", () => {
    const indexable = Object.entries(PAGE_META)
      .filter(([, meta]) => !meta.noindex)
      .map(([path]) => path)
      .sort();
    expect([...PUBLIC_STATIC_PATHS].sort()).toEqual(indexable);
    // Every noindex exact route is also disallowed in robots.txt
    // (by itself or a disallowed prefix).
    for (const [path, meta] of Object.entries(PAGE_META)) {
      if (!meta.noindex) continue;
      const covered = ROBOTS_DISALLOW_PATHS.some(
        (d) => path === d || path.startsWith(d.endsWith("/") ? d : d + "/"),
      );
      expect(covered, path).toBe(true);
    }
  });
});

describe("dynamic product/blog metadata", () => {
  it("builds product title/description/OG image from the real product", () => {
    const meta = productPageMeta({
      name: "Mama Bear Hoodie",
      description: "Soft fleece hoodie, pressed to order.",
      category: "Hoodies",
      imageUrl: "https://cdn.example/hoodie.jpg",
      status: "active",
    });
    expect(meta.title).toBe("Mama Bear Hoodie | Legz & Co.");
    expect(meta.description).toBe("Soft fleece hoodie, pressed to order.");
    expect(meta.ogType).toBe("product");
    expect(meta.noindex).toBe(false);
    const resolved = resolveMeta("/products/7", "https://example.test", meta);
    expect(resolved.canonicalUrl).toBe("https://example.test/products/7");
    expect(resolved.ogImageUrl).toBe("https://cdn.example/hoodie.jpg");
    expect(resolved.robots).toBe("index, follow");
  });

  it("noindexes inactive/archived products and falls back without a description", () => {
    for (const status of ["inactive", "archived"]) {
      expect(productPageMeta({ name: "Old Tee", status }).noindex).toBe(true);
    }
    const meta = productPageMeta({ name: "Plain Tee", category: "Tees", status: "active" });
    expect(meta.description).toContain("Plain Tee (Tees)");
    expect(meta.description.length).toBeLessThanOrEqual(160);
  });

  it("rejects unsafe og:image values, keeping the brand default", () => {
    for (const imageUrl of ["javascript:alert(1)", "//evil.example/x.jpg", 'x" onerror="1']) {
      const meta = productPageMeta({ name: "Tee", imageUrl, status: "active" });
      expect(resolveMeta("/products/1", "https://example.test", meta).ogImageUrl)
        .toBe("https://example.test/og-image.jpg");
    }
    const rel = productPageMeta({ name: "Tee", imageUrl: "/img/tee.jpg", status: "active" });
    expect(resolveMeta("/products/1", "https://example.test", rel).ogImageUrl)
      .toBe("https://example.test/img/tee.jpg");
  });

  it("builds article meta from a blog post, excerpt before body", () => {
    const meta = blogPostPageMeta({
      title: "New Press Day",
      excerpt: "What changed in the shop.",
      body: "Long body that should not win.",
      publishedAt: "2026-12-01T12:00:00Z",
    });
    expect(meta.title).toBe("New Press Day | Legz & Co.");
    expect(meta.description).toBe("What changed in the shop.");
    expect(meta.ogType).toBe("article");
    expect(meta.publishedAt).toBe("2026-12-01T12:00:00.000Z");
    const fromBody = blogPostPageMeta({ title: "T", body: "# Heading\n\nFirst **real** paragraph." });
    expect(fromBody.description).toBe("Heading First real paragraph.");
    expect(blogPostPageMeta({ title: "T", publishedAt: "not-a-date" }).publishedAt).toBeNull();
  });

  it("unavailable dynamic pages are noindex with no stale article/image tags", () => {
    for (const path of ["/blog", "/blog/gone", "/products/99"]) {
      const meta = unavailablePageMeta(path);
      expect(meta.noindex, path).toBe(true);
      expect(meta.ogType).toBe("website");
      expect(meta.publishedAt).toBeNull();
      expect(resolveMeta(path, "https://example.test", meta).robots).toContain("noindex");
    }
  });

  it("truncates long descriptions at a word boundary", () => {
    const long = "word ".repeat(60).trim();
    const out = truncateMetaText(long);
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toContain("  ");
  });
});

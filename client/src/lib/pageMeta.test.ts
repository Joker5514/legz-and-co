import { describe, expect, it } from "vitest";
import { metaForPath, normalizePath, resolveMeta } from "./pageMeta";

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
});

import { describe, expect, it } from "vitest";
import { buildRobotsTxt, buildSitemapXml, seoOrigin, sitemapEntries } from "./seo";
import { PUBLIC_STATIC_PATHS, ROBOTS_DISALLOW_PATHS } from "../shared/seoRoutes";

const PRIVATE = ["/admin", "/owner", "/cart", "/checkout", "/orders", "/profile", "/dashboard", "/track", "/api/"];

describe("sitemap entries (public only)", () => {
  it("includes every indexable static route and no private route", () => {
    const paths = sitemapEntries({ blogVisible: true }).map((e) => e.path);
    expect(paths).toEqual([...PUBLIC_STATIC_PATHS]);
    for (const p of paths) {
      for (const priv of PRIVATE) expect(p.startsWith(priv), p).toBe(false);
    }
  });

  it("omits the blog index and posts while the blog is not visible", () => {
    const paths = sitemapEntries({
      blogVisible: false,
      posts: [{ slug: "hello", publishedAt: "2026-12-01T00:00:00Z" }],
    }).map((e) => e.path);
    expect(paths).not.toContain("/blog");
    expect(paths.some((p) => p.startsWith("/blog/"))).toBe(false);
  });

  it("adds active-product and published-post paths, validating ids/slugs", () => {
    const entries = sitemapEntries({
      blogVisible: true,
      products: [
        { id: 7, updatedAt: "2026-12-20T00:00:00Z" },
        { id: 0 },
        { id: -3 },
        { id: 1.5 },
        { id: 7, updatedAt: "2026-12-21T00:00:00Z" },
      ],
      posts: [
        { slug: "hello-world", publishedAt: "2026-12-01T00:00:00Z" },
        { slug: "nested/path" },
        { slug: "  " },
        { slug: "a&b" },
      ],
    });
    const paths = entries.map((e) => e.path);
    expect(paths.filter((p) => p === "/products/7")).toHaveLength(1);
    expect(paths).not.toContain("/products/0");
    expect(paths).toContain("/blog/hello-world");
    expect(paths).toContain("/blog/a%26b");
    expect(paths.some((p) => p.includes("nested"))).toBe(false);
    expect(entries.find((e) => e.path === "/products/7")?.lastmod).toBe("2026-12-21T00:00:00.000Z");
  });

  it("renders valid XML with escaped absolute URLs and lastmod", () => {
    const xml = buildSitemapXml("https://example.test/", [
      { path: "/" },
      { path: "/blog/a%26b", lastmod: "2026-12-01T00:00:00.000Z" },
    ]);
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<loc>https://example.test/</loc>");
    expect(xml).toContain("<loc>https://example.test/blog/a%26b</loc>");
    expect(xml).toContain("<lastmod>2026-12-01T00:00:00.000Z</lastmod>");
    expect(xml.trimEnd().endsWith("</urlset>")).toBe(true);
  });
});

describe("robots.txt", () => {
  it("allows public crawling, disallows private paths, names the sitemap", () => {
    const txt = buildRobotsTxt("https://example.test/");
    expect(txt).toContain("User-agent: *");
    expect(txt).toContain("Allow: /");
    for (const path of ROBOTS_DISALLOW_PATHS) expect(txt).toContain(`Disallow: ${path}`);
    for (const priv of PRIVATE) expect(txt).toContain(`Disallow: ${priv}`);
    expect(txt).toContain("Sitemap: https://example.test/sitemap.xml");
    // No public landing page is disallowed.
    for (const path of PUBLIC_STATIC_PATHS) {
      if (path !== "/") expect(txt).not.toContain(`Disallow: ${path}\n`);
    }
  });
});

describe("seoOrigin", () => {
  const req = (host: string, protocol = "https") =>
    ({ protocol, get: (name: string) => (name === "host" ? host : undefined) }) as never;

  it("prefers the configured public URL over the request host", () => {
    expect(seoOrigin(req("evil.example"), { PUBLIC_BASE_URL: "https://legz.example/" } as never))
      .toBe("https://legz.example");
  });

  it("falls back to a validated request host and rejects injection", () => {
    expect(seoOrigin(req("shop.example:8443"), {} as never)).toBe("https://shop.example:8443");
    expect(seoOrigin(req("x.example/\nSitemap: https://evil.example"), {} as never))
      .toBe("http://localhost");
    expect(seoOrigin(req("shop.example"), { PUBLIC_BASE_URL: "javascript:alert(1)" } as never))
      .toBe("https://shop.example");
  });
});

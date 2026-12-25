/**
 * robots.txt + sitemap.xml — public routes only.
 *
 * Static entries come from shared/seoRoutes.ts (cross-checked against the
 * client's per-route meta in tests). Dynamic entries are added only for
 * content that is actually public: active products, and published blog
 * posts while the blog module is visible (AUTO). Drafts, inactive/archived
 * products, account/owner/admin and transactional routes never appear.
 * If the database is unavailable the sitemap still serves the static
 * public routes instead of erroring at crawlers.
 */
import type { Express, Request } from "express";
import { desc, eq } from "drizzle-orm";
import { blogPosts, products } from "../drizzle/schema";
import { PUBLIC_STATIC_PATHS, ROBOTS_DISALLOW_PATHS } from "../shared/seoRoutes";
import { getDb } from "./db";
import { blogPublicVisible } from "./plugins/blog";
import { getPluginModes } from "./plugins/registry";

export type SitemapEntry = { path: string; lastmod?: string | null };

const MAX_DYNAMIC_ENTRIES = 5000;

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function isoDate(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/**
 * Build the sitemap entry list: indexable static routes (the blog index
 * only while the blog is visible) plus validated dynamic public entries,
 * de-duplicated by path.
 */
export function sitemapEntries(input: {
  blogVisible: boolean;
  products?: Array<{ id: number; updatedAt?: string | Date | null }>;
  posts?: Array<{ slug: string; publishedAt?: string | Date | null; updatedAt?: string | Date | null }>;
}): SitemapEntry[] {
  const byPath = new Map<string, SitemapEntry>();
  for (const path of PUBLIC_STATIC_PATHS) {
    if (path === "/blog" && !input.blogVisible) continue;
    byPath.set(path, { path });
  }
  for (const product of input.products ?? []) {
    if (!Number.isInteger(product.id) || product.id <= 0) continue;
    const path = `/products/${product.id}`;
    byPath.set(path, { path, lastmod: isoDate(product.updatedAt) });
  }
  if (input.blogVisible) {
    for (const post of input.posts ?? []) {
      const slug = String(post.slug ?? "").trim();
      if (!slug || slug.includes("/")) continue;
      const path = `/blog/${encodeURIComponent(slug)}`;
      byPath.set(path, { path, lastmod: isoDate(post.updatedAt ?? post.publishedAt) });
    }
  }
  return Array.from(byPath.values());
}

export function buildSitemapXml(origin: string, entries: SitemapEntry[]): string {
  const base = origin.replace(/\/+$/, "");
  const urls = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `\n    <lastmod>${escapeXml(entry.lastmod)}</lastmod>` : "";
      return `  <url>\n    <loc>${escapeXml(base + entry.path)}</loc>${lastmod}\n  </url>`;
    })
    .join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export function buildRobotsTxt(origin: string): string {
  const base = origin.replace(/\/+$/, "");
  const disallow = ROBOTS_DISALLOW_PATHS.map((path) => `Disallow: ${path}`).join("\n");
  return `User-agent: *\nAllow: /\n${disallow}\n\nSitemap: ${base}/sitemap.xml\n`;
}

/**
 * Canonical origin for absolute sitemap/robots URLs. The configured public
 * URL wins (production requires it — see envValidation); the request host
 * is only a dev/staging fallback and is charset-validated so a spoofed
 * Host header cannot inject arbitrary URLs into the sitemap.
 */
export function seoOrigin(req: Pick<Request, "protocol" | "get">, env: NodeJS.ProcessEnv = process.env): string {
  for (const candidate of [env.PUBLIC_BASE_URL, env.VITE_FRONTEND_URL]) {
    const value = String(candidate ?? "").trim().replace(/\/+$/, "");
    if (/^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/.test(value)) return value;
  }
  const host = String(req.get("host") ?? "").trim().toLowerCase();
  const proto = req.protocol === "https" ? "https" : "http";
  return /^[A-Za-z0-9.-]+(?::\d+)?$/.test(host) ? `${proto}://${host}` : "http://localhost";
}

type DynamicEntries = Parameters<typeof sitemapEntries>[0];

async function dynamicEntries(): Promise<DynamicEntries> {
  let blogVisible = false;
  try {
    blogVisible = blogPublicVisible((await getPluginModes()).blog);
  } catch {
    blogVisible = false;
  }
  const db = await getDb().catch(() => null);
  if (!db) return { blogVisible, products: [], posts: [] };
  const [activeProducts, publishedPosts] = await Promise.all([
    db
      .select({ id: products.id, updatedAt: products.updatedAt })
      .from(products)
      .where(eq(products.status, "active"))
      .orderBy(desc(products.updatedAt))
      .limit(MAX_DYNAMIC_ENTRIES)
      .catch(() => []),
    blogVisible
      ? db
          .select({ slug: blogPosts.slug, publishedAt: blogPosts.publishedAt, updatedAt: blogPosts.updatedAt })
          .from(blogPosts)
          .where(eq(blogPosts.status, "published"))
          .orderBy(desc(blogPosts.publishedAt))
          .limit(MAX_DYNAMIC_ENTRIES)
          .catch(() => [])
      : Promise.resolve([]),
  ]);
  return { blogVisible, products: activeProducts, posts: publishedPosts };
}

export function registerSeoRoutes(app: Express): void {
  app.get("/robots.txt", (req, res) => {
    res
      .type("text/plain; charset=utf-8")
      .set("Cache-Control", "public, max-age=3600")
      .send(buildRobotsTxt(seoOrigin(req)));
  });
  app.get("/sitemap.xml", async (req, res) => {
    const dynamic = await dynamicEntries().catch(() => ({
      blogVisible: false,
      products: [],
      posts: [],
    }));
    const entries = sitemapEntries(dynamic);
    res
      .type("application/xml; charset=utf-8")
      .set("Cache-Control", "public, max-age=300, s-maxage=3600")
      .send(buildSitemapXml(seoOrigin(req), entries));
  });
}

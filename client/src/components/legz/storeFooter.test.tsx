import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
// Blog link is gated on plugins.publicModules (AUTO only); mock it.
let blogVisible = false;
vi.mock("@/lib/trpc", () => ({
  trpc: {
    plugins: {
      publicModules: {
        useQuery: () => ({
          data: { modules: [{ id: "blog", customerSurface: "/blog", visible: blogVisible }] },
        }),
      },
    },
  },
}));

import { FOOTER_LINK_GROUPS, StoreFooter, footerLinkGroups } from "./StoreFooter";

const renderFooter = () =>
  renderToStaticMarkup(
    <Router ssrPath="/">
      <StoreFooter />
    </Router>,
  );

/** The subpage map every footer must carry (routes other lanes are adding
 * included: /about, /shop, /custom-shirts, /faq, /policies, /sourcing). */
const EXPECTED: Record<string, string> = {
  "About / Meet Owner": "/about",
  Shop: "/shop",
  "New Releases": "/new-releases",
  "Custom Shirts": "/custom-shirts",
  "Design Studio": "/design-studio",
  "Virtual Try-On": "/try-on",
  Blog: "/blog",
  Help: "/help",
  FAQ: "/faq",
  Contact: "/contact",
  Policies: "/policies",
  Sourcing: "/sourcing",
};

describe("StoreFooter subpage link map", () => {
  it("carries every subpage exactly once, at its canonical route", () => {
    const links = FOOTER_LINK_GROUPS.flatMap((g) => g.links);
    expect(Object.fromEntries(links.map((l) => [l.label, l.href]))).toEqual(EXPECTED);
    expect(new Set(links.map((l) => l.href)).size).toBe(links.length);
  });

  it("hides Blog while the module is OFF/DRAFT and shows it in AUTO", () => {
    blogVisible = false;
    expect(renderFooter()).not.toContain('href="/blog"');
    expect(footerLinkGroups(false).flatMap((g) => g.links).some((l) => l.href === "/blog")).toBe(false);
    blogVisible = true;
    expect(renderFooter()).toContain('href="/blog"');
    blogVisible = false;
  });

  it("hides Virtual Try-On while the module is OFF/DRAFT and shows it in AUTO", () => {
    expect(footerLinkGroups(true, false).flatMap((g) => g.links).some((l) => l.href === "/try-on")).toBe(false);
    expect(footerLinkGroups(true, true).flatMap((g) => g.links).some((l) => l.href === "/try-on")).toBe(true);
  });

  it("renders a labelled footer nav with 44px link targets", () => {
    blogVisible = true;
    const html = renderFooter();
    blogVisible = false;
    expect(html).toContain('aria-label="Footer"');
    for (const [label, href] of Object.entries(EXPECTED).filter(([label]) => label !== "Virtual Try-On")) {
      expect(html).toContain(`href="${href}"`);
      expect(html).toContain(label.replace("&", "&amp;"));
    }
    // Every footer link is a full-height tap target (360px friendly).
    const anchors = html.match(/<a [^>]*>/g) ?? [];
    expect(anchors.length).toBeGreaterThanOrEqual(Object.keys(EXPECTED).length);
    for (const a of anchors) expect(a).toContain("min-h-11");
  });

  it("uses gold group headings on the black footer", () => {
    const html = renderFooter();
    expect(html).toContain("legz-eyebrow");
    expect(html).toContain("var(--ink-950)");
    expect(html).toContain("var(--gold-300)");
  });
});

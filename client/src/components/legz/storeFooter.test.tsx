import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { FOOTER_LINK_GROUPS, StoreFooter } from "./StoreFooter";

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
  "Custom Shirts": "/custom-shirts",
  "Design Studio": "/design-studio",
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

  it("renders a labelled footer nav with 44px link targets", () => {
    const html = renderFooter();
    expect(html).toContain('aria-label="Footer"');
    for (const [label, href] of Object.entries(EXPECTED)) {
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

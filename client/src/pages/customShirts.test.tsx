import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// StoreHeader reads tRPC module state; stub it so the landing renders bare.
vi.mock("@/components/legz/StoreHeader", () => ({
  StoreHeader: () => <header data-testid="store-header" />,
}));
// StoreFooter reads tRPC module visibility for the Blog link; stub OFF.
vi.mock("@/lib/trpc", () => ({
  trpc: {
    plugins: {
      publicModules: {
        useQuery: () => ({
          data: { modules: [{ id: "blog", customerSurface: "/blog", visible: false }] },
        }),
      },
    },
  },
}));

import { Router } from "wouter";
import CustomShirts from "./CustomShirts";
import { StoreFooter } from "@/components/legz/StoreFooter";

const html = renderToStaticMarkup(
  <Router ssrPath="/custom-shirts">
    <CustomShirts />
  </Router>,
);
const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("CustomShirts landing (/custom-shirts)", () => {
  it("renders hero with gold Legz span and CTAs to shop + design studio", () => {
    expect(html).toContain('class="legz-gold-word"');
    expect(text).toContain("Custom shirts, made personal by Legz &amp; Co.");
    expect(html).toContain('href="/products"');
    expect(html).toContain('href="/design-studio"');
  });

  it("shows all five craft-process steps from ABOUT-FOUNDER.md", () => {
    for (const step of [
      "Share the idea",
      "Confirm the details",
      "Prepare the design",
      "Make it by hand",
      "Final check and handoff",
    ]) {
      expect(text).toContain(step);
    }
    expect(text).toContain("confirmed before production");
  });

  it("makes no invented price or production-method claims", () => {
    expect(text).not.toMatch(/vinyl|DTF|embroidery|screen print/i);
    expect(text).not.toMatch(/\$\s?\d/);
  });
});

describe("StoreFooter", () => {
  it("links the marketing subpages and shop", () => {
    const footer = renderToStaticMarkup(
      <Router ssrPath="/custom-shirts">
        <StoreFooter />
      </Router>,
    );
    // Canonical footer is lane D's grouped subpage map (integration merge);
    // lane B's original footer linked /products with a tagline instead.
    expect(footer).toContain('href="/custom-shirts"');
    expect(footer).toContain('href="/design-studio"');
    expect(footer).toContain('href="/shop"');
    expect(footer).toContain('href="/help"');
    expect(footer).toContain("Legz &amp; Co.");
  });
});

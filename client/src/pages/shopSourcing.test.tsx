import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Router } from "wouter";
import { LEGZ_GOLD, ShopLanding } from "./Shop";
import { SourcingContent } from "./Sourcing";

const render = (node: React.ReactNode) =>
  renderToStaticMarkup(<Router ssrPath="/shop">{node}</Router>);

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("/shop landing", () => {
  it("is honest about an empty catalog and cites only the verified example", () => {
    const html = render(<ShopLanding products={[]} catalogState="ready" />);
    const t = text(html);
    expect(t).toContain("No products are showing online yet");
    expect(t).toContain("Faith Hope Love Crewneck is $18");
    expect(t).toContain("personalized name is +$5");
    expect(t).toContain("short- and long-sleeve tees are available");
    expect(t).not.toContain("in the shop now");
  });

  it("links into products, sourcing, design studio, and the owner teaser", () => {
    const html = render(<ShopLanding products={[]} catalogState="ready" />);
    for (const href of ["/products", "/sourcing", "/design-studio", "/about", "/support"]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(text(html)).toContain("Meet the owner");
    expect(text(html)).toContain("Heather Lee");
  });

  it("shows the real count and categories when the catalog has products", () => {
    const html = render(
      <ShopLanding
        catalogState="ready"
        products={[
          { id: 1, name: "Faith Hope Love Crewneck", category: "Crewnecks", basePrice: "18.00" },
          { id: 2, name: "Everyday Tee", category: "Tees", basePrice: "20.00" },
        ]}
      />,
    );
    const t = text(html);
    expect(t).toContain("2 products in the shop now");
    expect(html).toContain('href="/products?q=Crewnecks"');
    expect(html).toContain('href="/products?q=Tees"');
    expect(t).not.toContain("No products are showing");
  });

  it("does not claim an empty catalog while loading or on error", () => {
    const loading = text(render(<ShopLanding catalogState="loading" />));
    expect(loading).toContain("Loading the current catalog");
    expect(loading).not.toContain("No products are showing");
    const error = text(render(<ShopLanding catalogState="error" />));
    expect(error).toContain("catalog didn’t load");
    expect(error).not.toContain("No products are showing");
  });

  it("uses Legz gold headings", () => {
    expect(LEGZ_GOLD).toBe("#d4af37");
    const html = render(<ShopLanding products={[]} catalogState="ready" />);
    expect(html).toContain("legz-gold-word");
  });
});

describe("/sourcing", () => {
  it("states owner-led standards without invented suppliers/materials/certs", () => {
    const html = render(<SourcingContent />);
    const t = text(html);
    expect(t).toContain("Our Sourcing");
    expect(t).toContain("Details checked before production");
    expect(t).toContain("Inspected before handoff");
    expect(t).toContain("won’t find invented supplier names, material claims, or certifications");
    // No specific fabric, supplier, or certification is claimed anywhere.
    expect(t).not.toMatch(/cotton|polyester|Gildan|Bella|OEKO|GOTS|organic|premium blank/i);
    for (const href of ["/shop", "/products", "/about", "/support"]) {
      expect(html).toContain(`href="${href}"`);
    }
    expect(html).toContain("legz-gold-word");
  });
});

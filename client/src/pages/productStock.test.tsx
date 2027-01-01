import { afterAll, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/lib/trpc", () => {
  const product = {
    id: 1, name: "Test Tee", description: "Test", basePrice: "20.00",
    imageUrl: null, category: null, isCustomizable: false, status: "active",
  };
  const variants = [
    { id: 10, name: "Zero", size: "S", priceModifier: "0.00", stock: 0, status: "active" },
    { id: 11, name: "Null", size: "M", priceModifier: "0.00", stock: null, status: "active" },
    { id: 12, name: "Tracked", size: "L", priceModifier: "0.00", stock: 4, status: "active" },
  ];
  return {
    trpc: {
      useUtils: () => ({}),
      products: {
        getById: { useQuery: () => ({ data: product, isSuccess: true }) },
        getVariants: { useQuery: () => ({ data: variants, isSuccess: true }) },
      },
      owner: { storeStatus: { useQuery: () => ({ data: undefined }) } },
      cart: { addItem: { useMutation: () => ({ isPending: false }) } },
      wishlist: { add: { useMutation: () => ({ isPending: false }) } },
    },
  };
});
vi.mock("@/_core/hooks/useAuth", () => ({ useAuth: () => ({ isAuthenticated: true, loading: false }) }));
vi.mock("@/components/legz/StoreHeader", () => ({ StoreHeader: () => null }));
vi.mock("@/components/legz/StoreFooter", () => ({ StoreFooter: () => null }));
vi.mock("@/components/legz/CutoffBanner", () => ({ CutoffBanner: () => null }));
vi.mock("@/components/legz/StoreShell", () => ({
  StoreShell: ({ children }: { children?: unknown }) => children,
}));

import { Router } from "wouter";
import ProductDetail from "./ProductDetail";
import ProductCustomizer from "./ProductCustomizer";

afterAll(() => { vi.unstubAllGlobals(); });

describe("storefront stock display", () => {
  it("lets shoppers select zero-stock and null-stock variants on the product page", () => {
    const html = renderToStaticMarkup(<Router ssrPath="/products/1"><ProductDetail /></Router>);
    const buttons = Array.from(html.matchAll(/<button\b([^>]*)role="radio"([^>]*)>([\s\S]*?)<\/button>/g));
    expect(buttons).toHaveLength(3);
    for (const b of buttons) expect(b[1] + b[2]).not.toContain("disabled");
    expect(buttons[0][3]).toContain("Made to order");
    expect(buttons[1][3]).toContain("Made to order");
    expect(buttons[2][3]).not.toContain("Made to order");
    expect(html).not.toContain("Sold out");
  });

  it("lets shoppers select zero-stock and null-stock variants in the customizer", () => {
    vi.stubGlobal("window", { location: { search: "?x=1" }, addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal("localStorage", { getItem: () => null, setItem() {}, removeItem() {} });
    const html = renderToStaticMarkup(<Router ssrPath="/customize/1"><ProductCustomizer /></Router>);
    expect(html).toContain('<option value="10">Zero · Size S · Made to order</option>');
    expect(html).toContain('<option value="11">Null · Size M · Made to order</option>');
    expect(html).toContain('<option value="12">Tracked · Size L</option>');
    expect(html).not.toContain("Sold out");
  });
});

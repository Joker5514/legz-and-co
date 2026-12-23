import { describe, expect, it } from "vitest";
import { buildCartQuote, computeTotals, shippingPolicyText } from "./pricing";

const items = [
  { id: 11, productId: 1, variantId: null, quantity: 2, priceAtTime: "25.00" },
  { id: 12, productId: 2, variantId: 7, quantity: 1, priceAtTime: "19.99" },
];
const priced = [
  { productId: 1, quantity: 2, unitCents: 2500, totalCents: 5000, name: "Tee" },
  { productId: 2, variantId: 7, quantity: 1, unitCents: 2199, totalCents: 2199, name: "Hoodie (L)" },
];

describe("buildCartQuote", () => {
  it("uses server-priced lines and the same totals orders.create charges", () => {
    const q = buildCartQuote(items, priced);
    expect(q.lines.map((l) => [l.cartItemId, l.name, l.unitCents, l.lineCents])).toEqual([
      [11, "Tee", 2500, 5000],
      [12, "Hoodie (L)", 2199, 2199],
    ]);
    expect(q.totals).toEqual(computeTotals(priced));
    expect(q.issue).toBeNull();
    expect(q.shippingPolicy).toBe(shippingPolicyText());
  });

  it("returns no totals for an empty cart", () => {
    const q = buildCartQuote([], null);
    expect(q.lines).toEqual([]);
    expect(q.totals).toBeNull();
  });

  it("falls back to stored prices without totals when a line can't be priced", () => {
    const q = buildCartQuote(items, null, "Product 2 is not available");
    expect(q.totals).toBeNull();
    expect(q.issue).toBe("Product 2 is not available");
    expect(q.lines[1]).toMatchObject({ name: null, unitCents: 1999, lineCents: 1999 });
  });

  it("refuses misaligned priced lines", () => {
    expect(() => buildCartQuote(items, priced.slice(0, 1))).toThrow();
  });

  it("keeps all amounts as integer cents", () => {
    const q = buildCartQuote(items, priced);
    for (const l of q.lines) {
      expect(Number.isInteger(l.unitCents)).toBe(true);
      expect(Number.isInteger(l.lineCents)).toBe(true);
    }
  });
});

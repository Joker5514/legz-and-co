import { describe, expect, it } from "vitest";
import { CONEW_CATALOG, stagingCatalog, stagingBySlug } from "@shared/conewCatalog";
describe("conew staging catalog", () => {
  it("has all 67 staging designs with exact prices", () => {
    expect(CONEW_CATALOG).toHaveLength(67);
    expect(CONEW_CATALOG.filter(p=>p.basePrice==="18.00")).toHaveLength(26);
    expect(stagingBySlug("grinchy")?.basePrice).toBe("15.00");
    expect(stagingBySlug("heart-glasses-santa-tee")?.sizes).toEqual(["One size"]);
    const f=stagingBySlug("faith-hope-love"); expect(f?.colors).toHaveLength(6);
    expect(f?.description).toContain("+$5");
    expect(new Set(CONEW_CATALOG.map(p=>p.slug)).size).toBe(67);
    expect(CONEW_CATALOG.filter(p=>p.category==="New Year Tees")).toHaveLength(39);
    expect(CONEW_CATALOG.filter(p=>p.category==="New Year Tees").every(p=>p.basePrice==="11.00" && p.sizes.length===5)).toBe(true);
    expect(stagingCatalog.every(p=>p.id<0 && p.imageUrl.startsWith("/products/"))).toBe(true);
  });
});

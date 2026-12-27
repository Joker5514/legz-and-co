import { describe, expect, it } from "vitest";
import { COLLECTIONS, newReleases } from "./NewReleases";
describe("new releases catalog", () => {
  it("holds all 39 newest tees grouped without overlap", () => {
    expect(newReleases).toHaveLength(39);
    const grouped = COLLECTIONS.flatMap((c) => c.items);
    expect(grouped).toHaveLength(39);
    expect(new Set(grouped.map((p) => p.slug)).size).toBe(39);
    expect(grouped.every((p) => p.id < 0 && p.imageUrl.startsWith("/products/"))).toBe(true);
  });
});

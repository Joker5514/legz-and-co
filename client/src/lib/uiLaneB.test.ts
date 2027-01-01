import { describe, expect, it } from "vitest";
import { stagingCatalog } from "@shared/conewCatalog";
import { previewProductMeta, resolveMeta } from "./pageMeta";
import { shouldHideFloatingPills, turnaroundCopy, VERIFIED_TURNAROUND } from "./shopFacts";
import { handoffFromSearch, handoffPath, isSafeDesignUrl } from "./designHandoff";

describe("staging preview product meta (all 67)", () => {
  it("catalog really has 67 staging designs", () => {
    expect(stagingCatalog).toHaveLength(67);
  });
  it("every preview URL gets its own title/canonical and is noindex while staging", () => {
    for (const p of stagingCatalog) {
      const path = "/products/preview-" + p.slug;
      const meta = resolveMeta(path, "https://example.test", previewProductMeta(p));
      expect(meta.title, p.slug).toContain(p.name);
      expect(meta.canonicalUrl, p.slug).toBe("https://example.test" + path);
      expect(meta.canonicalUrl, p.slug).not.toContain("NaN");
      expect(meta.robots, p.slug).toContain("noindex");
      expect(meta.ogImageUrl, p.slug).toBe(p.imageUrl.startsWith("/") ? "https://example.test" + p.imageUrl : p.imageUrl);
    }
  });
});

describe("turnaround copy", () => {
  it("falls back to the verified 2–3 business days everywhere", () => {
    expect(turnaroundCopy()).toBe(VERIFIED_TURNAROUND);
    expect(turnaroundCopy(null)).toContain("2–3 business days");
    expect(turnaroundCopy("  ")).toContain("2–3 business days");
  });
  it("owner-set turnaround still wins and is punctuated once", () => {
    expect(turnaroundCopy("Made to order in 4 business days")).toBe(
      "Made to order in 4 business days.",
    );
    expect(turnaroundCopy("Ready Friday.")).toBe("Ready Friday.");
  });
});

describe("floating pills visibility", () => {
  it("hides on checkout/admin/owner/confirmation, shows elsewhere", () => {
    for (const p of ["/checkout", "/admin", "/admin/orders", "/owner", "/owner/products", "/order-confirmation/12"]) {
      expect(shouldHideFloatingPills(p), p).toBe(true);
    }
    for (const p of ["/", "/shop", "/products", "/cart", "/design-studio"]) {
      expect(shouldHideFloatingPills(p), p).toBe(false);
    }
  });
});

describe("design hand-off", () => {
  it("round-trips design + prompt + style through the URL", () => {
    const path = handoffPath("/design-studio", {
      designUrl: "https://cdn.example.test/design.png",
      prompt: "gold crown, bold letters",
      style: "modern",
    });
    expect(handoffFromSearch(path.slice(path.indexOf("?")))).toEqual({
      designUrl: "https://cdn.example.test/design.png",
      prompt: "gold crown, bold letters",
      style: "modern",
    });
  });
  it("keeps long data-URI designs out of the URL but keeps the prompt", () => {
    const long = "data:image/png;base64," + "a".repeat(4000);
    const path = handoffPath("/customize", { designUrl: long, prompt: "crown" });
    expect(path).not.toContain("base64");
    expect(path).toContain("prompt=crown");
  });
  it("rejects unsafe design URLs", () => {
    expect(isSafeDesignUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeDesignUrl("//evil.example/x.png")).toBe(false);
    expect(isSafeDesignUrl("data:text/html,<script>")).toBe(false);
    expect(handoffFromSearch("?design=javascript:alert(1)&prompt=x")).toEqual({ prompt: "x" });
  });
});

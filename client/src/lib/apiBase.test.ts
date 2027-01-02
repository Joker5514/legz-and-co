import { describe, expect, it } from "vitest";
import { apiUrl, normalizeApiBase, resolveAssetUrl } from "./apiBase";

describe("normalizeApiBase", () => {
  it("unset/blank stays same-origin", () => {
    expect(normalizeApiBase(undefined)).toBe("");
    expect(normalizeApiBase("  ")).toBe("");
  });
  it("accepts https host and strips trailing slash", () => {
    expect(normalizeApiBase("https://legz.example.com/")).toBe("https://legz.example.com");
  });
  it("rejects non-http schemes and garbage", () => {
    expect(normalizeApiBase("javascript:alert(1)")).toBe("");
    expect(normalizeApiBase("not a url")).toBe("");
  });
});

describe("apiUrl / resolveAssetUrl", () => {
  it("web (no base) is unchanged", () => {
    expect(apiUrl("/api/trpc", "")).toBe("/api/trpc");
    expect(resolveAssetUrl("/products/tee.jpg", "")).toBe("/products/tee.jpg");
  });
  it("native base prefixes API and server-relative images", () => {
    expect(apiUrl("/api/oauth/login", "https://h.example")).toBe("https://h.example/api/oauth/login");
    expect(resolveAssetUrl("/products/tee.jpg", "https://h.example")).toBe("https://h.example/products/tee.jpg");
  });
  it("absolute URLs pass through, dangerous ones drop", () => {
    expect(resolveAssetUrl("https://cdn.example/x.jpg", "https://h.example")).toBe("https://cdn.example/x.jpg");
    expect(resolveAssetUrl("//evil.example/x.jpg", "https://h.example")).toBe("");
    expect(resolveAssetUrl("javascript:alert(1)", "https://h.example")).toBe("");
    expect(resolveAssetUrl(null, "https://h.example")).toBe("");
  });
});

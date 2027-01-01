import { describe, expect, it, vi } from "vitest";
import { DEFAULT_PLUGIN_MODES } from "@shared/plugins";
import {
  TRYON_DEMO_LABEL,
  clampTryOnOverlay,
  defaultTryOnOverlay,
  photoBytesMatchMime,
  validateTryOnPhoto,
} from "@shared/tryOn";
import { assertTryOnUsable, generateTryOn, tryOnAiConfigured, validateTryOnRequest, type TryOnRequest } from "./plugins/tryOn";
import { rateLimited, resetRateLimitsForTests } from "./rateLimit";

const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
const base: TryOnRequest = {
  garmentName: "Prayer Warrior Crewneck Sweatshirt",
  garmentImageUrl: "/products/prayer-warrior.webp",
  size: "M",
  consent: true,
  person: { kind: "upload", mimeType: "image/png", base64: pngB64 },
};
const auto = { ...DEFAULT_PLUGIN_MODES, virtual_try_on: "AUTO" as const };
const draft = { ...DEFAULT_PLUGIN_MODES, virtual_try_on: "DRAFT" as const };

describe("virtual try-on validation", () => {
  it("rejects bad type, oversize, and renamed non-images", () => {
    expect(validateTryOnPhoto({ mimeType: "image/gif", byteLength: 100 })).toMatch(/JPG, PNG, or WebP/);
    expect(validateTryOnPhoto({ mimeType: "image/png", byteLength: 6 * 1024 * 1024 })).toMatch(/5 MB/);
    expect(validateTryOnPhoto({ mimeType: "image/png", byteLength: 100 })).toBeNull();
    expect(photoBytesMatchMime("image/png", Buffer.from(pngB64, "base64"))).toBe(true);
    expect(photoBytesMatchMime("image/png", Buffer.from("not an image at all"))).toBe(false);
    expect(() => validateTryOnRequest({ ...base, person: { kind: "upload", mimeType: "image/png", base64: Buffer.from("hello world hello").toString("base64") } })).toThrow(/not a JPG/);
  });

  it("requires consent and a real size/pose", () => {
    expect(() => validateTryOnRequest({ ...base, consent: false })).toThrow(/permission/);
    expect(() => validateTryOnRequest({ ...base, person: { kind: "stock", poseId: "nope" } })).toThrow(/model pose/);
    expect(() => validateTryOnRequest(base)).not.toThrow();
  });

  it("overlay scales with size and clamps", () => {
    expect(defaultTryOnOverlay("2XL").widthPct).toBeGreaterThan(defaultTryOnOverlay("S").widthPct);
    expect(clampTryOnOverlay({ widthPct: 999, centerXPct: -5, topPct: 999, opacity: 9 }))
      .toEqual({ widthPct: 110, centerXPct: 0, topPct: 80, opacity: 1 });
  });
});

describe("virtual try-on toggle gating", () => {
  it("OFF blocks everyone; DRAFT is owner/developer only; AUTO allows customers", () => {
    expect(() => assertTryOnUsable(DEFAULT_PLUGIN_MODES, "super_admin")).toThrow(/switched off/);
    expect(() => assertTryOnUsable(draft, "user")).toThrow(/not switched on for customers/);
    expect(() => assertTryOnUsable(draft, "management_admin")).not.toThrow();
    expect(() => assertTryOnUsable(auto, "user")).not.toThrow();
  });
});

describe("virtual try-on adapter modes", () => {
  it("no provider env = labeled demo, no server image, no fetch", async () => {
    const fetchFn = vi.fn();
    const r = await generateTryOn(auto, "user", base, {} as NodeJS.ProcessEnv, fetchFn as any);
    expect(r.mode).toBe("demo-composite");
    expect(r.imageUrl).toBeNull();
    expect(r.label).toBe(TRYON_DEMO_LABEL);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(tryOnAiConfigured({} as NodeJS.ProcessEnv)).toBe(false);
  });

  it("provider env = AI render via adapter contract; failure never fakes", async () => {
    const env = { TRYON_PROVIDER_URL: "https://provider.example/tryon", TRYON_PROVIDER_API_KEY: "test-only" } as NodeJS.ProcessEnv;
    expect(tryOnAiConfigured(env)).toBe(true);
    const ok = vi.fn(async () => new Response(JSON.stringify({ imageUrl: "https://cdn.example/r.png" }), { status: 200 }));
    const r = await generateTryOn(auto, "user", base, env, ok as any);
    expect(r.mode).toBe("ai");
    expect(r.imageUrl).toBe("https://cdn.example/r.png");
    expect(r.label).toMatch(/approximate/);
    const bad = vi.fn(async () => new Response("no", { status: 500 }));
    await expect(generateTryOn(auto, "user", base, env, bad as any)).rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
  });

  it("stock pose stays demo even with a provider (no person photo to send)", async () => {
    const env = { TRYON_PROVIDER_URL: "https://provider.example/tryon", TRYON_PROVIDER_API_KEY: "test-only" } as NodeJS.ProcessEnv;
    const r = await generateTryOn(auto, "user", { ...base, person: { kind: "stock", poseId: "front" } }, env, vi.fn() as any);
    expect(r.mode).toBe("demo-composite");
  });
});

describe("virtual try-on daily cap bucket", () => {
  it("rateLimited enforces the per-user daily limit", () => {
    resetRateLimitsForTests();
    const day = 24 * 60 * 60 * 1000;
    expect(rateLimited("try-on-daily:test", 2, day)).toBe(false);
    expect(rateLimited("try-on-daily:test", 2, day)).toBe(false);
    expect(rateLimited("try-on-daily:test", 2, day)).toBe(true);
    resetRateLimitsForTests();
  });
});

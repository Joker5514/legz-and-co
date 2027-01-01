import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLUGIN_MODES } from "@shared/plugins";
import {
  DEFAULT_GEMINI_IMAGE_MODEL,
  GeminiImageError,
  geminiImageConfigured,
  geminiImageModel,
  generateGeminiImage,
} from "./_core/geminiImage";
import { generateImage, imageGenerationConfigured } from "./_core/imageGeneration";
import { generateTryOn, loadGarmentImage, tryOnAiConfigured, type TryOnRequest } from "./plugins/tryOn";
import { imageDailyBudgetExhausted, resetRateLimitsForTests } from "./rateLimit";

// Fake key for request-shape tests only — never a real credential, and
// assertions check the header NAME, never echo the value.
const env = { GEMINI_API_KEY: "test-only-not-a-real-key" } as NodeJS.ProcessEnv;
const outB64 = Buffer.from("fake-png-bytes").toString("base64");

function geminiOk() {
  return vi.fn(async () =>
    new Response(
      JSON.stringify({
        candidates: [
          { content: { parts: [{ text: "done" }, { inlineData: { mimeType: "image/png", data: outB64 } }] } },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  );
}

beforeEach(() => resetRateLimitsForTests());

describe("gemini image adapter", () => {
  it("configured/model from env presence only; bad model falls back", () => {
    expect(geminiImageConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(geminiImageConfigured(env)).toBe(true);
    expect(geminiImageConfigured({ GOOGLE_API_KEY: "x" } as NodeJS.ProcessEnv)).toBe(true);
    expect(geminiImageModel({} as NodeJS.ProcessEnv)).toBe(DEFAULT_GEMINI_IMAGE_MODEL);
    expect(geminiImageModel({ GEMINI_IMAGE_MODEL: "gemini-3.1-flash-lite-image" } as NodeJS.ProcessEnv))
      .toBe("gemini-3.1-flash-lite-image");
    expect(geminiImageModel({ GEMINI_IMAGE_MODEL: "../evil?x=1" } as NodeJS.ProcessEnv))
      .toBe(DEFAULT_GEMINI_IMAGE_MODEL);
  });

  it("no key = explicit not_configured, no fetch", async () => {
    const fetchFn = vi.fn();
    await expect(
      generateGeminiImage({ prompt: "a tee" }, {} as NodeJS.ProcessEnv, fetchFn as any),
    ).rejects.toMatchObject({ kind: "not_configured" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("request shape: model URL, x-goog-api-key header, prompt + inline images, IMAGE modality", async () => {
    const fetchFn = geminiOk();
    const r = await generateGeminiImage(
      {
        prompt: "put garment on person",
        images: [
          { mimeType: "image/png", base64: "personb64" },
          { mimeType: "image/webp", base64: "garmentb64" },
        ],
      },
      env,
      fetchFn as any,
    );
    expect(r.dataUrl).toBe(`data:image/png;base64,${outB64}`);
    expect(r.model).toBe(DEFAULT_GEMINI_IMAGE_MODEL);
    const [url, init] = fetchFn.mock.calls[0] as any[];
    expect(url).toBe(
      `https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_GEMINI_IMAGE_MODEL}:generateContent`,
    );
    expect(Object.keys(init.headers)).toContain("x-goog-api-key");
    expect(url).not.toContain("test-only");
    expect(init.body).not.toContain("test-only");
    const body = JSON.parse(init.body);
    expect(body.generationConfig.responseModalities).toEqual(["TEXT", "IMAGE"]);
    expect(body.contents[0].parts[0]).toEqual({ text: "put garment on person" });
    expect(body.contents[0].parts[1]).toEqual({ inline_data: { mime_type: "image/png", data: "personb64" } });
    expect(body.contents[0].parts[2]).toEqual({ inline_data: { mime_type: "image/webp", data: "garmentb64" } });
  });

  it("auth/quota/no-image errors are explicit and never fake output", async () => {
    const auth = vi.fn(async () => new Response("nope", { status: 403 }));
    await expect(generateGeminiImage({ prompt: "x" }, env, auth as any))
      .rejects.toMatchObject({ kind: "auth", status: 403 });
    const quota = vi.fn(async () => new Response("slow down", { status: 429 }));
    await expect(generateGeminiImage({ prompt: "x" }, env, quota as any))
      .rejects.toMatchObject({ kind: "quota", status: 429 });
    const empty = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "filtered" }] } }] }), { status: 200 }));
    await expect(generateGeminiImage({ prompt: "x" }, env, empty as any))
      .rejects.toBeInstanceOf(GeminiImageError);
    await expect(generateGeminiImage({ prompt: "x" }, env, empty as any))
      .rejects.toMatchObject({ kind: "no_image" });
  });

  it("timeout aborts and reports kind=timeout", async () => {
    const hang = vi.fn((_url: string, init: any) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const e = new Error("aborted"); e.name = "AbortError"; reject(e);
        });
      }));
    await expect(generateGeminiImage({ prompt: "x", timeoutMs: 5 }, env, hang as any))
      .rejects.toMatchObject({ kind: "timeout" });
  });
});

describe("design text-to-image via Gemini", () => {
  it("prompt-only generation returns data URL; configured reflects Gemini", async () => {
    expect(imageGenerationConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(imageGenerationConfigured(env)).toBe(true);
    const fetchFn = geminiOk();
    const r = await generateImage({ prompt: "gold crown tee design" }, env, fetchFn as any);
    expect(r.url).toBe(`data:image/png;base64,${outB64}`);
    const body = JSON.parse((fetchFn.mock.calls[0] as any[])[1].body);
    expect(body.contents[0].parts).toEqual([{ text: "gold crown tee design" }]);
  });

  it("refine with data-URL original sends it as inline image; internal URL refused", async () => {
    const fetchFn = geminiOk();
    await generateImage(
      { prompt: "make it bolder", originalImages: [{ url: `data:image/png;base64,${outB64}` }] },
      env,
      fetchFn as any,
    );
    const body = JSON.parse((fetchFn.mock.calls[0] as any[])[1].body);
    expect(body.contents[0].parts[1]).toEqual({ inline_data: { mime_type: "image/png", data: outB64 } });
    await expect(
      generateImage(
        { prompt: "x", originalImages: [{ url: "https://127.0.0.1/secret.png" }] },
        env,
        vi.fn() as any,
      ),
    ).rejects.toThrow(/public https/);
  });
});

describe("virtual try-on via Gemini", () => {
  const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
  const base: TryOnRequest = {
    garmentName: "Prayer Warrior Crewneck Sweatshirt",
    garmentImageUrl: "/products/prayer-warrior.webp",
    size: "M",
    consent: true,
    person: { kind: "upload", mimeType: "image/png", base64: pngB64 },
  };
  const auto = { ...DEFAULT_PLUGIN_MODES, virtual_try_on: "AUTO" as const };

  it("Gemini key = AI render, person image 1 + garment image 2, exact-design prompt", async () => {
    expect(tryOnAiConfigured(env)).toBe(true);
    const fetchFn = geminiOk();
    const r = await generateTryOn(auto, "user", base, env, fetchFn as any);
    expect(r.mode).toBe("ai");
    expect(r.imageUrl).toBe(`data:image/png;base64,${outB64}`);
    expect(r.label).toMatch(/approximate/);
    const body = JSON.parse((fetchFn.mock.calls[0] as any[])[1].body);
    expect(body.contents[0].parts[0].text).toMatch(/image 2/);
    expect(body.contents[0].parts[0].text).toMatch(/Preserve the person's face/);
    expect(body.contents[0].parts[1].inline_data).toEqual({ mime_type: "image/png", data: pngB64 });
    expect(body.contents[0].parts[2].inline_data.mime_type).toBe("image/webp");
    expect(body.contents[0].parts[2].inline_data.data.length).toBeGreaterThan(1000);
  });

  it("Gemini wins over generic provider; quota surfaces as TOO_MANY_REQUESTS", async () => {
    const both = { ...env, TRYON_PROVIDER_URL: "https://provider.example/tryon", TRYON_PROVIDER_API_KEY: "test-only" } as NodeJS.ProcessEnv;
    const quota = vi.fn(async () => new Response("slow down", { status: 429 }));
    await expect(generateTryOn(auto, "user", base, both, quota as any))
      .rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
    expect((quota.mock.calls[0] as any[])[0]).toContain("generativelanguage.googleapis.com");
  });

  it("garment loader rejects traversal and non-https", async () => {
    await expect(loadGarmentImage("/products/../secret.webp")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(loadGarmentImage("http://example.com/g.png")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    const g = await loadGarmentImage("/products/prayer-warrior.webp");
    expect(g.mimeType).toBe("image/webp");
  });
});

describe("store-wide paid image daily cap", () => {
  it("default 100, env override, invalid falls back (never disables)", () => {
    const small = { GEMINI_IMAGE_DAILY_LIMIT_GLOBAL: "2" } as NodeJS.ProcessEnv;
    expect(imageDailyBudgetExhausted(1, small)).toBe(false);
    expect(imageDailyBudgetExhausted(1, small)).toBe(false);
    expect(imageDailyBudgetExhausted(1, small)).toBe(true);
    resetRateLimitsForTests();
    const invalid = { GEMINI_IMAGE_DAILY_LIMIT_GLOBAL: "banana" } as NodeJS.ProcessEnv;
    expect(imageDailyBudgetExhausted(100, invalid)).toBe(false);
    expect(imageDailyBudgetExhausted(1, invalid)).toBe(true);
  });
});

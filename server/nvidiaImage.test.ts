import { beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_PLUGIN_MODES } from "@shared/plugins";
import {
  DEFAULT_NVIDIA_IMAGE_EDIT_MODEL,
  DEFAULT_NVIDIA_IMAGE_MODEL,
  NvidiaImageError,
  editNvidiaImage,
  generateNvidiaImage,
  nvidiaImageConfigured,
  nvidiaImageEditEnabled,
  nvidiaImageEditModel,
  nvidiaImageModel,
} from "./_core/nvidiaImage";
import { generateImage, imageGenerationConfigured } from "./_core/imageGeneration";
import { generateTryOn, tryOnAiConfigured, tryOnNvidiaPrompt, type TryOnRequest } from "./plugins/tryOn";
import { imageDailyBudgetExhausted, imageDailyLimit, resetRateLimitsForTests } from "./rateLimit";

// Fake keys for request-shape tests only — never real credentials, and
// assertions check header NAMES / absence of the value, never echo it.
const nvidiaEnv = { NVIDIA_API_KEY: "test-only-not-a-real-key" } as NodeJS.ProcessEnv;
const geminiEnv = { GEMINI_API_KEY: "test-only-not-a-real-key" } as NodeJS.ProcessEnv;
const outB64 = Buffer.from("fake-jpeg-bytes").toString("base64");
const pngOutB64 = Buffer.from("fake-png-bytes").toString("base64");

function nvidiaOk() {
  return vi.fn(async () =>
    new Response(JSON.stringify({ artifacts: [{ base64: outB64, finishReason: "SUCCESS" }] }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }),
  );
}

function geminiOk() {
  return vi.fn(async () =>
    new Response(
      JSON.stringify({
        candidates: [
          { content: { parts: [{ inlineData: { mimeType: "image/png", data: pngOutB64 } }] } },
        ],
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    ),
  );
}

/** Route mock fetch by host so chain order is observable. */
function chainFetch(handlers: { nvidia?: () => Promise<Response>; gemini?: () => Promise<Response>; generic?: () => Promise<Response> }) {
  return vi.fn(async (url: string) => {
    if (url.includes("ai.api.nvidia.com")) return handlers.nvidia!();
    if (url.includes("generativelanguage.googleapis.com")) return handlers.gemini!();
    return handlers.generic!();
  });
}
const okJson = (body: unknown) => async () => new Response(JSON.stringify(body), { status: 200 });
const fail = (status: number) => async () => new Response("nope", { status });

beforeEach(() => resetRateLimitsForTests());

describe("nvidia image adapter", () => {
  it("configured/model/edit-gate from env presence only; bad model falls back", () => {
    expect(nvidiaImageConfigured({} as NodeJS.ProcessEnv)).toBe(false);
    expect(nvidiaImageConfigured(nvidiaEnv)).toBe(true);
    expect(nvidiaImageConfigured({ NVIDIA_NIM_API_KEY: "x" } as NodeJS.ProcessEnv)).toBe(true);
    expect(nvidiaImageModel({} as NodeJS.ProcessEnv)).toBe(DEFAULT_NVIDIA_IMAGE_MODEL);
    expect(nvidiaImageEditModel({} as NodeJS.ProcessEnv)).toBe(DEFAULT_NVIDIA_IMAGE_EDIT_MODEL);
    expect(nvidiaImageModel({ NVIDIA_IMAGE_MODEL: "black-forest-labs/flux.1-dev" } as NodeJS.ProcessEnv))
      .toBe("black-forest-labs/flux.1-dev");
    expect(nvidiaImageModel({ NVIDIA_IMAGE_MODEL: "../evil?x=1" } as NodeJS.ProcessEnv))
      .toBe(DEFAULT_NVIDIA_IMAGE_MODEL);
    expect(nvidiaImageEditEnabled({} as NodeJS.ProcessEnv)).toBe(true);
    expect(nvidiaImageEditEnabled({ NVIDIA_IMAGE_EDIT_ENABLED: "0" } as NodeJS.ProcessEnv)).toBe(false);
    expect(nvidiaImageEditEnabled({ NVIDIA_IMAGE_EDIT_ENABLED: "off" } as NodeJS.ProcessEnv)).toBe(false);
    expect(nvidiaImageEditEnabled({ NVIDIA_IMAGE_EDIT_ENABLED: "1" } as NodeJS.ProcessEnv)).toBe(true);
  });

  it("no key = explicit not_configured, no fetch", async () => {
    const fetchFn = vi.fn();
    await expect(generateNvidiaImage({ prompt: "a tee" }, {} as NodeJS.ProcessEnv, fetchFn as any))
      .rejects.toMatchObject({ kind: "not_configured" });
    await expect(editNvidiaImage({ prompt: "x", image: "data:image/png;base64,AA==" }, {} as NodeJS.ProcessEnv, fetchFn as any))
      .rejects.toMatchObject({ kind: "not_configured" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("schnell request shape: genai URL, Bearer header name only, prompt/width/height, artifacts parse", async () => {
    const fetchFn = nvidiaOk();
    const r = await generateNvidiaImage({ prompt: "gold crown tee design" }, nvidiaEnv, fetchFn as any);
    expect(r.dataUrl).toBe(`data:image/jpeg;base64,${outB64}`);
    expect(r.model).toBe(DEFAULT_NVIDIA_IMAGE_MODEL);
    expect(r.provider).toBe("nvidia");
    const [url, init] = fetchFn.mock.calls[0] as any[];
    expect(url).toBe(`https://ai.api.nvidia.com/v1/genai/${DEFAULT_NVIDIA_IMAGE_MODEL}`);
    expect(Object.keys(init.headers)).toContain("authorization");
    expect(url).not.toContain("test-only");
    expect(init.body).not.toContain("test-only");
    expect(JSON.parse(init.body)).toEqual({ prompt: "gold crown tee design", width: 1024, height: 1024 });
  });

  it("kontext body shape: prompt + data-URL image, optionals only when provided, prompt capped at 10000", async () => {
    const fetchFn = nvidiaOk();
    await editNvidiaImage(
      { prompt: "wear the crewneck", image: { mimeType: "image/png", base64: "personb64" } },
      nvidiaEnv,
      fetchFn as any,
    );
    const [url, init] = fetchFn.mock.calls[0] as any[];
    expect(url).toBe(`https://ai.api.nvidia.com/v1/genai/${DEFAULT_NVIDIA_IMAGE_EDIT_MODEL}`);
    expect(JSON.parse(init.body)).toEqual({
      prompt: "wear the crewneck",
      image: "data:image/png;base64,personb64",
    });

    const fetchFn2 = nvidiaOk();
    await editNvidiaImage(
      {
        prompt: "x".repeat(12_000),
        image: { buffer: Buffer.from("img"), mimeType: "image/jpeg" },
        steps: 28,
        cfgScale: 3.5,
      },
      nvidiaEnv,
      fetchFn2 as any,
    );
    const body2 = JSON.parse((fetchFn2.mock.calls[0] as any[])[1].body);
    expect(body2.prompt.length).toBe(10_000);
    expect(body2.image).toBe(`data:image/jpeg;base64,${Buffer.from("img").toString("base64")}`);
    expect(body2.steps).toBe(28);
    expect(body2.cfg_scale).toBe(3.5);
    expect(body2).not.toHaveProperty("width");
  });

  it("auth/quota/no-image errors explicit, body never echoed, never fake output", async () => {
    const auth = vi.fn(async () => new Response("secret account detail", { status: 401 }));
    const authErr = await generateNvidiaImage({ prompt: "x" }, nvidiaEnv, auth as any).catch((e) => e);
    expect(authErr).toBeInstanceOf(NvidiaImageError);
    expect(authErr).toMatchObject({ kind: "auth", status: 401 });
    expect(authErr.message).not.toContain("secret account detail");
    expect(authErr.message).not.toContain("test-only");

    const quota = vi.fn(async () => new Response("slow down", { status: 429 }));
    await expect(generateNvidiaImage({ prompt: "x" }, nvidiaEnv, quota as any))
      .rejects.toMatchObject({ kind: "quota", status: 429 });
    const credits = vi.fn(async () => new Response("pay up", { status: 402 }));
    await expect(generateNvidiaImage({ prompt: "x" }, nvidiaEnv, credits as any))
      .rejects.toMatchObject({ kind: "quota", status: 402 });

    const empty = vi.fn(async () => new Response(JSON.stringify({ artifacts: [] }), { status: 200 }));
    await expect(generateNvidiaImage({ prompt: "x" }, nvidiaEnv, empty as any))
      .rejects.toMatchObject({ kind: "no_image" });
    const rejected = vi.fn(async () => new Response("example_id only", { status: 400 }));
    await expect(editNvidiaImage({ prompt: "x", image: "data:image/png;base64,AA==" }, nvidiaEnv, rejected as any))
      .rejects.toMatchObject({ kind: "provider", status: 400 });
  });

  it("timeout aborts and reports kind=timeout", async () => {
    const hang = vi.fn((_url: string, init: any) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          const e = new Error("aborted"); e.name = "AbortError"; reject(e);
        });
      }));
    await expect(generateNvidiaImage({ prompt: "x", timeoutMs: 5 }, nvidiaEnv, hang as any))
      .rejects.toMatchObject({ kind: "timeout" });
  });
});

describe("design chain: NVIDIA > Gemini > Forge, honest error with no fallback", () => {
  it("NVIDIA key wins for text-to-image; configured reflects NVIDIA alone", async () => {
    expect(imageGenerationConfigured(nvidiaEnv)).toBe(true);
    const fetchFn = chainFetch({
      nvidia: okJson({ artifacts: [{ base64: outB64 }] }),
      gemini: async () => { throw new Error("gemini must not be called"); },
    });
    const r = await generateImage({ prompt: "tee design" }, { ...nvidiaEnv, ...geminiEnv }, fetchFn as any);
    expect(r.provider).toBe("nvidia");
    expect(r.url).toBe(`data:image/jpeg;base64,${outB64}`);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("NVIDIA failure falls through to Gemini and reports provider=gemini", async () => {
    const fetchFn = chainFetch({
      nvidia: fail(429),
      gemini: okJson({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: pngOutB64 } }] } }] }),
    });
    const r = await generateImage({ prompt: "tee design" }, { ...nvidiaEnv, ...geminiEnv }, fetchFn as any);
    expect(r.provider).toBe("gemini");
    expect(r.url).toBe(`data:image/png;base64,${pngOutB64}`);
    expect((fetchFn.mock.calls[0] as any[])[0]).toContain("ai.api.nvidia.com");
    expect((fetchFn.mock.calls[1] as any[])[0]).toContain("generativelanguage.googleapis.com");
  });

  it("NVIDIA failure with no fallback surfaces the honest NVIDIA error", async () => {
    const fetchFn = chainFetch({ nvidia: fail(401) });
    await expect(generateImage({ prompt: "tee" }, nvidiaEnv, fetchFn as any))
      .rejects.toMatchObject({ kind: "auth" });
  });

  it("no NVIDIA key = Gemini as before (no-key fallback)", async () => {
    const fetchFn = geminiOk();
    const r = await generateImage({ prompt: "tee" }, geminiEnv, fetchFn as any);
    expect(r.provider).toBe("gemini");
    expect((fetchFn.mock.calls[0] as any[])[0]).toContain("generativelanguage.googleapis.com");
  });

  it("refine uses kontext edit; kontext rejection falls through to Gemini with the original image", async () => {
    const original = `data:image/png;base64,${pngOutB64}`;
    const okFetch = chainFetch({ nvidia: okJson({ artifacts: [{ base64: outB64 }] }) });
    const r1 = await generateImage(
      { prompt: "make it bolder", originalImages: [{ url: original }] },
      { ...nvidiaEnv, ...geminiEnv },
      okFetch as any,
    );
    expect(r1.provider).toBe("nvidia");
    expect((okFetch.mock.calls[0] as any[])[0]).toContain("flux.1-kontext-dev");
    expect(JSON.parse((okFetch.mock.calls[0] as any[])[1].body).image).toBe(original);

    const rejectFetch = chainFetch({
      nvidia: fail(400),
      gemini: okJson({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: pngOutB64 } }] } }] }),
    });
    const r2 = await generateImage(
      { prompt: "make it bolder", originalImages: [{ url: original }] },
      { ...nvidiaEnv, ...geminiEnv },
      rejectFetch as any,
    );
    expect(r2.provider).toBe("gemini");
    const geminiBody = JSON.parse((rejectFetch.mock.calls[1] as any[])[1].body);
    expect(geminiBody.contents[0].parts[1]).toEqual({ inline_data: { mime_type: "image/png", data: pngOutB64 } });
  });

  it("edit disabled: refine skips NVIDIA edit, text still uses NVIDIA", async () => {
    const env = { ...nvidiaEnv, ...geminiEnv, NVIDIA_IMAGE_EDIT_ENABLED: "0" } as NodeJS.ProcessEnv;
    const fetchFn = chainFetch({
      nvidia: okJson({ artifacts: [{ base64: outB64 }] }),
      gemini: okJson({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: pngOutB64 } }] } }] }),
    });
    const refined = await generateImage(
      { prompt: "bolder", originalImages: [{ url: `data:image/png;base64,${pngOutB64}` }] },
      env,
      fetchFn as any,
    );
    expect(refined.provider).toBe("gemini");
    expect((fetchFn.mock.calls[0] as any[])[0]).toContain("generativelanguage.googleapis.com");

    const text = await generateImage({ prompt: "tee" }, env, fetchFn as any);
    expect(text.provider).toBe("nvidia");
  });
});

describe("virtual try-on chain: NVIDIA > Gemini > generic > demo", () => {
  const pngB64 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]).toString("base64");
  const base: TryOnRequest = {
    garmentName: "Prayer Warrior Crewneck Sweatshirt",
    garmentImageUrl: "/products/prayer-warrior.webp",
    size: "M",
    color: "black",
    consent: true,
    person: { kind: "upload", mimeType: "image/png", base64: pngB64 },
  };
  const auto = { ...DEFAULT_PLUGIN_MODES, virtual_try_on: "AUTO" as const };
  const genericEnv = {
    TRYON_PROVIDER_URL: "https://provider.example/tryon",
    TRYON_PROVIDER_API_KEY: "test-only",
  } as NodeJS.ProcessEnv;

  it("NVIDIA first: kontext single-image edit, garment described from catalog, provider=nvidia", async () => {
    expect(tryOnAiConfigured(nvidiaEnv)).toBe(true);
    const fetchFn = chainFetch({
      nvidia: okJson({ artifacts: [{ base64: outB64 }] }),
      gemini: async () => { throw new Error("gemini must not be called"); },
    });
    const r = await generateTryOn(auto, "user", base, { ...nvidiaEnv, ...geminiEnv }, fetchFn as any);
    expect(r.mode).toBe("ai");
    expect(r.provider).toBe("nvidia");
    expect(r.imageUrl).toBe(`data:image/jpeg;base64,${outB64}`);
    const [url, init] = fetchFn.mock.calls[0] as any[];
    expect(url).toContain("flux.1-kontext-dev");
    const body = JSON.parse(init.body);
    expect(body.image).toBe(`data:image/png;base64,${pngB64}`);
    expect(body.prompt).toContain("Prayer Warrior Crewneck Sweatshirt");
    expect(body.prompt).toContain("black");
    expect(body.prompt).toContain("size M");
    expect(tryOnNvidiaPrompt(base)).toMatch(/Preserve the person's face/);
  });

  it("kontext failure falls through to Gemini two-image edit, provider=gemini", async () => {
    const fetchFn = chainFetch({
      nvidia: fail(400),
      gemini: okJson({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: pngOutB64 } }] } }] }),
    });
    const r = await generateTryOn(auto, "user", base, { ...nvidiaEnv, ...geminiEnv }, fetchFn as any);
    expect(r.provider).toBe("gemini");
    expect(r.imageUrl).toBe(`data:image/png;base64,${pngOutB64}`);
    const geminiBody = JSON.parse((fetchFn.mock.calls[1] as any[])[1].body);
    expect(geminiBody.contents[0].parts[1].inline_data).toEqual({ mime_type: "image/png", data: pngB64 });
    expect(geminiBody.contents[0].parts[2].inline_data.mime_type).toBe("image/webp");
  });

  it("NVIDIA failure with only generic configured falls through to generic", async () => {
    const fetchFn = chainFetch({
      nvidia: fail(429),
      generic: okJson({ imageUrl: "https://cdn.example/r.png" }),
    });
    const r = await generateTryOn(auto, "user", base, { ...nvidiaEnv, ...genericEnv }, fetchFn as any);
    expect(r.provider).toBe("generic");
    expect(r.imageUrl).toBe("https://cdn.example/r.png");
  });

  it("NVIDIA failure with no fallback: honest error, never fake AI; quota = TOO_MANY_REQUESTS", async () => {
    const bad = chainFetch({ nvidia: fail(500) });
    await expect(generateTryOn(auto, "user", base, nvidiaEnv, bad as any))
      .rejects.toMatchObject({ code: "INTERNAL_SERVER_ERROR" });
    const quota = chainFetch({ nvidia: fail(429) });
    await expect(generateTryOn(auto, "user", base, nvidiaEnv, quota as any))
      .rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  });

  it("no keys = demo; NVIDIA key with edit disabled = demo (nothing to render with)", async () => {
    const fetchFn = vi.fn();
    const demo = await generateTryOn(auto, "user", base, {} as NodeJS.ProcessEnv, fetchFn as any);
    expect(demo).toMatchObject({ mode: "demo-composite", provider: "demo", imageUrl: null });

    const editOff = { ...nvidiaEnv, NVIDIA_IMAGE_EDIT_ENABLED: "0" } as NodeJS.ProcessEnv;
    expect(tryOnAiConfigured(editOff)).toBe(false);
    const demo2 = await generateTryOn(auto, "user", base, editOff, fetchFn as any);
    expect(demo2).toMatchObject({ mode: "demo-composite", provider: "demo" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("edit disabled + Gemini = Gemini renders, NVIDIA never called", async () => {
    const env = { ...nvidiaEnv, ...geminiEnv, NVIDIA_IMAGE_EDIT_ENABLED: "false" } as NodeJS.ProcessEnv;
    const fetchFn = chainFetch({
      nvidia: async () => { throw new Error("nvidia edit must not be called"); },
      gemini: okJson({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: pngOutB64 } }] } }] }),
    });
    const r = await generateTryOn(auto, "user", base, env, fetchFn as any);
    expect(r.provider).toBe("gemini");
  });
});

describe("store-wide daily image cap: IMAGE_ primary, GEMINI_ alias", () => {
  it("default 100; new name wins; alias still works; invalid falls back, never disables", () => {
    expect(imageDailyLimit({} as NodeJS.ProcessEnv)).toBe(100);
    expect(imageDailyLimit({ IMAGE_DAILY_LIMIT_GLOBAL: "5" } as NodeJS.ProcessEnv)).toBe(5);
    expect(imageDailyLimit({ GEMINI_IMAGE_DAILY_LIMIT_GLOBAL: "7" } as NodeJS.ProcessEnv)).toBe(7);
    expect(
      imageDailyLimit({ IMAGE_DAILY_LIMIT_GLOBAL: "5", GEMINI_IMAGE_DAILY_LIMIT_GLOBAL: "7" } as NodeJS.ProcessEnv),
    ).toBe(5);
    expect(
      imageDailyLimit({ IMAGE_DAILY_LIMIT_GLOBAL: "banana", GEMINI_IMAGE_DAILY_LIMIT_GLOBAL: "7" } as NodeJS.ProcessEnv),
    ).toBe(7);
    expect(imageDailyLimit({ IMAGE_DAILY_LIMIT_GLOBAL: "0" } as NodeJS.ProcessEnv)).toBe(100);
    expect(imageDailyLimit({ GEMINI_IMAGE_DAILY_LIMIT_GLOBAL: "banana" } as NodeJS.ProcessEnv)).toBe(100);

    const small = { IMAGE_DAILY_LIMIT_GLOBAL: "2" } as NodeJS.ProcessEnv;
    expect(imageDailyBudgetExhausted(1, small)).toBe(false);
    expect(imageDailyBudgetExhausted(1, small)).toBe(false);
    expect(imageDailyBudgetExhausted(1, small)).toBe(true);
  });
});

/**
 * Image generation helper.
 *
 * Provider order (server-side, env presence only):
 * 1. Google Gemini image API (GEMINI_API_KEY / GOOGLE_API_KEY) — Randy's
 *    chosen text-to-image provider, Jan 1 2027. See _core/geminiImage.ts.
 *    Returns a data URL (or a stored URL when Forge storage is also set).
 * 2. Internal Forge ImageService (BUILT_IN_FORGE_API_URL/KEY) — legacy.
 * Neither set = explicit error; callers show the honest demo state.
 *
 * Example usage:
 *   const { url: imageUrl } = await generateImage({
 *     prompt: "A serene landscape with mountains"
 *   });
 */
import { storagePut } from "server/storage";
import { ENV } from "./env";
import {
  geminiImageConfigured,
  generateGeminiImage,
  type GeminiInputImage,
} from "./geminiImage";

export type GenerateImageOptions = {
  prompt: string;
  originalImages?: Array<{
    url?: string;
    b64Json?: string;
    mimeType?: string;
  }>;
};

export type GenerateImageResponse = {
  url?: string;
};

/** True when any image provider is plugged in (honest demo state in UI). */
export function imageGenerationConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    geminiImageConfigured(env) ||
    Boolean(env.BUILT_IN_FORGE_API_URL?.trim() && env.BUILT_IN_FORGE_API_KEY?.trim())
  );
}

const MAX_INPUT_IMAGE_BYTES = 5 * 1024 * 1024;

/** Resolve an original image to inline bytes for Gemini. */
async function toGeminiInputImage(
  image: NonNullable<GenerateImageOptions["originalImages"]>[number],
  fetchFn: typeof fetch,
): Promise<GeminiInputImage> {
  if (image.b64Json) {
    return { mimeType: image.mimeType ?? "image/png", base64: image.b64Json };
  }
  if (!image.url) throw new Error("Original image needs a URL or base64 data");
  const dataMatch = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(image.url);
  if (dataMatch) return { mimeType: dataMatch[1], base64: dataMatch[2] };
  // Public https only — never fetch internal hosts (SSRF guard).
  let url: URL;
  try { url = new URL(image.url); } catch { throw new Error("Original image URL is invalid"); }
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== "https:" ||
    host === "localhost" || host.endsWith(".local") || host.endsWith(".internal") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
    host === "::1" || host.startsWith("[")
  ) {
    throw new Error("Original image must be a public https URL");
  }
  const res = await fetchFn(url.toString()).catch(() => null);
  const contentType = res?.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!res?.ok || !contentType.startsWith("image/")) {
    throw new Error("Original image could not be loaded");
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_INPUT_IMAGE_BYTES) {
    throw new Error("Original image is too large");
  }
  return { mimeType: contentType, base64: bytes.toString("base64") };
}

export async function generateImage(
  options: GenerateImageOptions,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<GenerateImageResponse> {
  if (geminiImageConfigured(env)) {
    const images: GeminiInputImage[] = [];
    for (const original of options.originalImages ?? []) {
      images.push(await toGeminiInputImage(original, fetchFn));
    }
    const result = await generateGeminiImage(
      { prompt: options.prompt, images },
      env,
      fetchFn,
    );
    // Prefer a stored URL when Forge storage is configured; a data URL
    // works everywhere an <img src> does and keeps Gemini-only setups live.
    if (ENV.forgeApiUrl && ENV.forgeApiKey) {
      try {
        const ext = result.mimeType.split("/")[1]?.replace("jpeg", "jpg") ?? "png";
        const { url } = await storagePut(
          `generated/${Date.now()}.${ext}`,
          Buffer.from(result.base64, "base64"),
          result.mimeType,
        );
        return { url };
      } catch {
        return { url: result.dataUrl };
      }
    }
    return { url: result.dataUrl };
  }

  if (!ENV.forgeApiUrl) {
    throw new Error("BUILT_IN_FORGE_API_URL is not configured");
  }
  if (!ENV.forgeApiKey) {
    throw new Error("BUILT_IN_FORGE_API_KEY is not configured");
  }

  // Build the full URL by appending the service path to the base URL
  const baseUrl = ENV.forgeApiUrl.endsWith("/")
    ? ENV.forgeApiUrl
    : `${ENV.forgeApiUrl}/`;
  const fullUrl = new URL(
    "images.v1.ImageService/GenerateImage",
    baseUrl
  ).toString();

  const response = await fetchFn(fullUrl, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "connect-protocol-version": "1",
      authorization: `Bearer ${ENV.forgeApiKey}`,
    },
    body: JSON.stringify({
      prompt: options.prompt,
      original_images: options.originalImages || [],
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(
      `Image generation request failed (${response.status} ${response.statusText})${detail ? `: ${detail}` : ""}`
    );
  }

  const result = (await response.json()) as {
    image: {
      b64Json: string;
      mimeType: string;
    };
  };
  const base64Data = result.image.b64Json;
  const buffer = Buffer.from(base64Data, "base64");

  // Save to S3
  const { url } = await storagePut(
    `generated/${Date.now()}.png`,
    buffer,
    result.image.mimeType
  );
  return {
    url,
  };
}

/**
 * Image generation helper (Design-with-AI text / variations / refine).
 *
 * Provider chain (server-side, env presence only), Randy Jan 1 2027:
 * 1. NVIDIA NIM free-credit key (NVIDIA_API_KEY / NVIDIA_NIM_API_KEY) —
 *    FLUX.1-schnell text-to-image, FLUX.1-kontext-dev single-image edit
 *    for refine. Free trial credits, amount unpublished, prototyping
 *    terms; kontext hosted-preview editing of real photos is UNVERIFIED
 *    (see _core/nvidiaImage.ts). NVIDIA_IMAGE_EDIT_ENABLED=0 skips the
 *    edit step only.
 * 2. Google Gemini image API (GEMINI_API_KEY / GOOGLE_API_KEY) —
 *    ~$0.039/render, no free tier. See _core/geminiImage.ts. NVIDIA
 *    failures fall through to Gemini when it is configured, so spent
 *    free credits or a rejected kontext edit still render (paid).
 * 3. Internal Forge ImageService (BUILT_IN_FORGE_API_URL/KEY) — legacy.
 * None set = explicit error; callers show the honest demo state. The
 * provider that actually rendered is returned in `provider` metadata.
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
import {
  editNvidiaImage,
  generateNvidiaImage,
  nvidiaImageConfigured,
  nvidiaImageEditEnabled,
  NvidiaImageError,
} from "./nvidiaImage";

export type GenerateImageOptions = {
  prompt: string;
  originalImages?: Array<{
    url?: string;
    b64Json?: string;
    mimeType?: string;
  }>;
};

export type ImageProvider = "nvidia" | "gemini" | "forge";

export type GenerateImageResponse = {
  url?: string;
  /** Which provider in the chain actually rendered. */
  provider?: ImageProvider;
};

function forgeConfigured(env: NodeJS.ProcessEnv): boolean {
  return Boolean(
    (env.BUILT_IN_FORGE_API_URL?.trim() || ENV.forgeApiUrl) &&
      (env.BUILT_IN_FORGE_API_KEY?.trim() || ENV.forgeApiKey),
  );
}

/** True when any image provider is plugged in (honest demo state in UI). */
export function imageGenerationConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return nvidiaImageConfigured(env) || geminiImageConfigured(env) || forgeConfigured(env);
}

const MAX_INPUT_IMAGE_BYTES = 5 * 1024 * 1024;

/** Resolve an original image to inline bytes for NVIDIA/Gemini. */
async function toInputImage(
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

/**
 * Prefer a stored URL when Forge storage is configured; a data URL works
 * everywhere an <img src> does and keeps key-only setups live.
 */
async function maybeStore(
  result: { mimeType: string; base64: string; dataUrl: string },
  provider: ImageProvider,
): Promise<GenerateImageResponse> {
  if (ENV.forgeApiUrl && ENV.forgeApiKey) {
    try {
      const ext = result.mimeType.split("/")[1]?.replace("jpeg", "jpg") ?? "png";
      const { url } = await storagePut(
        `generated/${Date.now()}.${ext}`,
        Buffer.from(result.base64, "base64"),
        result.mimeType,
      );
      return { url, provider };
    } catch {
      return { url: result.dataUrl, provider };
    }
  }
  return { url: result.dataUrl, provider };
}

export async function generateImage(
  options: GenerateImageOptions,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<GenerateImageResponse> {
  const hasOriginals = (options.originalImages?.length ?? 0) > 0;
  const nvidia = nvidiaImageConfigured(env);
  const nvidiaEdit = nvidia && nvidiaImageEditEnabled(env);
  const gemini = geminiImageConfigured(env);
  const forge = forgeConfigured(env);

  // Resolve originals once for the NVIDIA/Gemini edit steps. A bad or
  // internal original URL fails explicitly here — never silently dropped
  // into a text-only render the customer did not ask for. (Forge-only
  // setups keep the legacy pass-through below.)
  let images: GeminiInputImage[] = [];
  if (hasOriginals && (nvidiaEdit || gemini)) {
    for (const original of options.originalImages ?? []) {
      images.push(await toInputImage(original, fetchFn));
    }
  }

  // 1. NVIDIA free credits first.
  if (nvidia && (!hasOriginals || nvidiaEdit)) {
    try {
      const result = hasOriginals
        ? await editNvidiaImage({ prompt: options.prompt, image: images[0] }, env, fetchFn)
        : await generateNvidiaImage({ prompt: options.prompt, width: 1024, height: 1024 }, env, fetchFn);
      return maybeStore(result, "nvidia");
    } catch (error) {
      // Fall through to Gemini/Forge when configured (spent credits,
      // rejected kontext preview edit, quota...). With no fallback the
      // honest NVIDIA error surfaces — never a fake image.
      if (!(error instanceof NvidiaImageError) || (!gemini && !forge)) throw error;
    }
  }

  // 2. Gemini paid fallback.
  if (gemini) {
    try {
      const result = await generateGeminiImage(
        { prompt: options.prompt, images },
        env,
        fetchFn,
      );
      return maybeStore(result, "gemini");
    } catch (error) {
      if (!forge) throw error;
      // else fall through to legacy Forge below.
    }
  }

  // 3. Legacy Forge.
  const forgeApiUrl = env.BUILT_IN_FORGE_API_URL?.trim() || ENV.forgeApiUrl;
  const forgeApiKey = env.BUILT_IN_FORGE_API_KEY?.trim() || ENV.forgeApiKey;
  if (!forgeApiUrl) {
    throw new Error(
      nvidia && hasOriginals && !nvidiaEdit
        ? "NVIDIA image editing is disabled (NVIDIA_IMAGE_EDIT_ENABLED) and no Gemini/Forge fallback is configured"
        : "No image provider is configured (set NVIDIA_API_KEY or GEMINI_API_KEY in hosting settings)",
    );
  }
  if (!forgeApiKey) {
    throw new Error("BUILT_IN_FORGE_API_KEY is not configured");
  }

  // Build the full URL by appending the service path to the base URL
  const baseUrl = forgeApiUrl.endsWith("/")
    ? forgeApiUrl
    : `${forgeApiUrl}/`;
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
      authorization: `Bearer ${forgeApiKey}`,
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
  const mimeType = result.image.mimeType || "image/png";
  return maybeStore(
    {
      mimeType,
      base64: result.image.b64Json,
      dataUrl: `data:${mimeType};base64,${result.image.b64Json}`,
    },
    "forge",
  );
}

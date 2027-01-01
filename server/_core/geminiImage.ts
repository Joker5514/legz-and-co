/**
 * Google Gemini image adapter (Nano Banana family) — Legz & Co's chosen
 * text-to-image / multi-image-edit provider (Randy, Jan 1 2027).
 *
 * Server-side only. The API key is read from env (GEMINI_API_KEY, with
 * GOOGLE_API_KEY as fallback) and sent in the x-goog-api-key header; the
 * value is never returned, logged, or embedded in error messages.
 *
 * Model: GEMINI_IMAGE_MODEL, default "gemini-2.5-flash-image" (GA,
 * multi-image fusion up to 3 inputs, ~$0.039/image standard, NO free API
 * tier — billing must be enabled on the Google project). Earliest shutdown
 * Mar 15 2027; Google recommends gemini-3.1-flash-lite-image (~$0.0336/1K)
 * but that model is not optimized for multiple reference inputs, so try-on
 * stays on 2.5-flash-image until a multi-reference successor is verified.
 * Switching is an env change only.
 */

export const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-2.5-flash-image";
export const GEMINI_IMAGE_COST_USD = 0.039;

export interface GeminiInputImage {
  mimeType: string;
  /** Raw base64 (no data: prefix). */
  base64: string;
}

export interface GeminiImageResult {
  mimeType: string;
  base64: string;
  dataUrl: string;
  model: string;
}

export type GeminiImageErrorKind =
  | "not_configured"
  | "auth"
  | "quota"
  | "timeout"
  | "no_image"
  | "provider";

export class GeminiImageError extends Error {
  readonly kind: GeminiImageErrorKind;
  readonly status: number | null;
  constructor(kind: GeminiImageErrorKind, message: string, status: number | null = null) {
    super(message);
    this.name = "GeminiImageError";
    this.kind = kind;
    this.status = status;
  }
}

/** Presence only for callers; the value stays inside this module. */
export function geminiImageConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GEMINI_API_KEY?.trim() || env.GOOGLE_API_KEY?.trim());
}

export function geminiImageModel(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.GEMINI_IMAGE_MODEL?.trim();
  // Model goes into the URL path — allow only a plain model id.
  if (raw && /^[A-Za-z0-9][A-Za-z0-9.\-]*$/.test(raw)) return raw;
  return DEFAULT_GEMINI_IMAGE_MODEL;
}

const DEFAULT_TIMEOUT_MS = 60_000;

export async function generateGeminiImage(
  options: { prompt: string; images?: GeminiInputImage[]; timeoutMs?: number },
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<GeminiImageResult> {
  const apiKey = env.GEMINI_API_KEY?.trim() || env.GOOGLE_API_KEY?.trim();
  if (!apiKey) {
    throw new GeminiImageError(
      "not_configured",
      "Gemini image generation is not configured (set GEMINI_API_KEY in hosting settings).",
    );
  }
  const model = geminiImageModel(env);
  const parts: Array<Record<string, unknown>> = [{ text: options.prompt }];
  for (const image of options.images ?? []) {
    parts.push({ inline_data: { mime_type: image.mimeType, data: image.base64 } });
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchFn(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
        }),
        signal: controller.signal,
      },
    );
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new GeminiImageError("timeout", "Gemini image generation timed out — try again.");
    }
    throw new GeminiImageError("provider", "Gemini image generation could not be reached — try again.");
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    // Never echo the response body: it can carry project/key detail.
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      throw new GeminiImageError(
        "auth",
        "Gemini rejected the request (check GEMINI_API_KEY and that billing is enabled on the Google project — the image model has no free tier).",
        response.status,
      );
    }
    if (response.status === 429) {
      throw new GeminiImageError(
        "quota",
        "Gemini image quota reached — try again later.",
        response.status,
      );
    }
    throw new GeminiImageError(
      "provider",
      `Gemini image generation failed (HTTP ${response.status}) — try again.`,
      response.status,
    );
  }

  const data = (await response.json().catch(() => null)) as {
    candidates?: Array<{
      content?: {
        parts?: Array<{
          inlineData?: { mimeType?: unknown; data?: unknown };
          inline_data?: { mime_type?: unknown; data?: unknown };
        }>;
      };
    }>;
  } | null;
  const responseParts = data?.candidates?.[0]?.content?.parts ?? [];
  for (const part of responseParts) {
    const inline = part.inlineData ?? part.inline_data;
    const mimeType =
      (part.inlineData?.mimeType as string | undefined) ??
      (part.inline_data?.mime_type as string | undefined);
    if (inline && typeof inline.data === "string" && inline.data.length > 0) {
      const mime = typeof mimeType === "string" && mimeType.startsWith("image/") ? mimeType : "image/png";
      return {
        mimeType: mime,
        base64: inline.data,
        dataUrl: `data:${mime};base64,${inline.data}`,
        model,
      };
    }
  }
  throw new GeminiImageError(
    "no_image",
    "Gemini returned no image (the prompt may have been filtered) — try different wording.",
  );
}

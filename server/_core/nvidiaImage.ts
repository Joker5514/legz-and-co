/**
 * NVIDIA NIM image adapter — Legz & Co's PRIMARY image provider (Randy,
 * Jan 1 2027: "Use NVIDIA's API keys, one of the free version keys").
 * Gemini (server/_core/geminiImage.ts, ~$0.039/render, no free tier) is
 * the fallback; see the provider chain in server/_core/imageGeneration.ts
 * (Design-with-AI) and server/plugins/tryOn.ts (Virtual Try-On).
 *
 * Server-side only. The key is read from env (NVIDIA_API_KEY, with
 * NVIDIA_NIM_API_KEY as fallback) and sent as an Authorization: Bearer
 * header; the value is never returned, logged, or embedded in errors.
 * Provider response bodies are never echoed either.
 *
 * Verified against build.nvidia.com docs, Jan 1 2027:
 * - Text-to-image: POST https://ai.api.nvidia.com/v1/genai/{model}
 *   default model black-forest-labs/flux.1-schnell, body
 *   { prompt, width, height }, response artifacts[].base64 (JPEG).
 * - Image edit: default model black-forest-labs/flux.1-kontext-dev,
 *   body { prompt (required, max 10000 chars), image (required) } plus
 *   optional height/width/cfg_scale/aspect_ratio/samples/steps.
 *
 * ⚠️ UNVERIFIED EDIT PATH: NVIDIA's hosted preview docs for kontext say
 * "Preview API NIM supports only a predefined set of images" in the form
 * data:image/png;example_id,{example_id} with example_id in [0,2]. Real
 * customer-photo editing on the free hosted endpoint may therefore be
 * rejected (one third-party report claims hosted FLUX editing does not
 * work via API at all). We send the standard self-hosted NIM format
 * data:<mime>;base64,<b64>. Edit is ON by default when a key is set
 * (NVIDIA_IMAGE_EDIT_ENABLED=0/false/off/no disables it), failures
 * surface explicitly, and callers fall through to Gemini when it is
 * configured. Text-to-image (schnell) is the solid free win; treat
 * kontext try-on/refine as best-effort until a live render proves it.
 *
 * Cost: build.nvidia.com signup includes free trial credits under
 * prototyping terms. The credit amount is unpublished and NOT unlimited
 * — when credits run out, calls fail (quota/auth) and the chain falls
 * through to Gemini if configured. Check the balance at
 * build.nvidia.com. Model overrides: NVIDIA_IMAGE_MODEL (text),
 * NVIDIA_IMAGE_EDIT_MODEL (edit) — env change only.
 */

export const DEFAULT_NVIDIA_IMAGE_MODEL = "black-forest-labs/flux.1-schnell";
export const DEFAULT_NVIDIA_IMAGE_EDIT_MODEL = "black-forest-labs/flux.1-kontext-dev";

export interface NvidiaInputImage {
  mimeType: string;
  /** Raw base64 (no data: prefix). */
  base64: string;
}

export interface NvidiaImageResult {
  mimeType: string;
  base64: string;
  dataUrl: string;
  model: string;
  provider: "nvidia";
}

export type NvidiaImageErrorKind =
  | "not_configured"
  | "auth"
  | "quota"
  | "timeout"
  | "no_image"
  | "provider";

export class NvidiaImageError extends Error {
  readonly kind: NvidiaImageErrorKind;
  readonly status: number | null;
  constructor(kind: NvidiaImageErrorKind, message: string, status: number | null = null) {
    super(message);
    this.name = "NvidiaImageError";
    this.kind = kind;
    this.status = status;
  }
}

/** Presence only for callers; the value stays inside this module. */
export function nvidiaImageConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.NVIDIA_API_KEY?.trim() || env.NVIDIA_NIM_API_KEY?.trim());
}

/**
 * Edit (kontext) gate. Default ON when a key is set; set
 * NVIDIA_IMAGE_EDIT_ENABLED=0/false/off/no to skip NVIDIA editing
 * entirely (text-to-image still uses NVIDIA). See the unverified
 * preview-endpoint caveat at the top of this file.
 */
export function nvidiaImageEditEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.NVIDIA_IMAGE_EDIT_ENABLED?.trim().toLowerCase();
  return !(raw === "0" || raw === "false" || raw === "off" || raw === "no");
}

function validModel(raw: string | undefined, fallback: string): string {
  const value = raw?.trim();
  // Model goes into the URL path — allow only a plain model id
  // (optionally namespaced, e.g. black-forest-labs/flux.1-schnell).
  if (
    value &&
    /^[A-Za-z0-9][A-Za-z0-9.\-_]*(\/[A-Za-z0-9][A-Za-z0-9.\-_]*)*$/.test(value) &&
    !value.includes("..")
  ) {
    return value;
  }
  return fallback;
}

export function nvidiaImageModel(env: NodeJS.ProcessEnv = process.env): string {
  return validModel(env.NVIDIA_IMAGE_MODEL, DEFAULT_NVIDIA_IMAGE_MODEL);
}

export function nvidiaImageEditModel(env: NodeJS.ProcessEnv = process.env): string {
  return validModel(env.NVIDIA_IMAGE_EDIT_MODEL, DEFAULT_NVIDIA_IMAGE_EDIT_MODEL);
}

const DEFAULT_TIMEOUT_MS = 60_000;
const KONTEXT_PROMPT_MAX = 10_000;

async function callNvidiaImage(
  model: string,
  body: Record<string, unknown>,
  env: NodeJS.ProcessEnv,
  fetchFn: typeof fetch,
  timeoutMs: number | undefined,
): Promise<NvidiaImageResult> {
  const apiKey = env.NVIDIA_API_KEY?.trim() || env.NVIDIA_NIM_API_KEY?.trim();
  if (!apiKey) {
    throw new NvidiaImageError(
      "not_configured",
      "NVIDIA image generation is not configured (set NVIDIA_API_KEY in hosting settings).",
    );
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? DEFAULT_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetchFn(`https://ai.api.nvidia.com/v1/genai/${model}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new NvidiaImageError("timeout", "NVIDIA image generation timed out — try again.");
    }
    throw new NvidiaImageError("provider", "NVIDIA image generation could not be reached — try again.");
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    // Never echo the response body: it can carry account/key detail.
    if (response.status === 401 || response.status === 403) {
      throw new NvidiaImageError(
        "auth",
        "NVIDIA rejected the request (check NVIDIA_API_KEY and the free-credit balance at build.nvidia.com).",
        response.status,
      );
    }
    if (response.status === 402 || response.status === 429) {
      throw new NvidiaImageError(
        "quota",
        "NVIDIA image quota/credits reached — check the free-credit balance at build.nvidia.com, or try again later.",
        response.status,
      );
    }
    throw new NvidiaImageError(
      "provider",
      `NVIDIA image generation failed (HTTP ${response.status}) — try again.`,
      response.status,
    );
  }

  const data = (await response.json().catch(() => null)) as {
    artifacts?: Array<{ base64?: unknown }>;
  } | null;
  const base64 = data?.artifacts?.[0]?.base64;
  if (typeof base64 === "string" && base64.length > 0) {
    // Hosted FLUX NIMs return JPEG artifacts.
    return {
      mimeType: "image/jpeg",
      base64,
      dataUrl: `data:image/jpeg;base64,${base64}`,
      model,
      provider: "nvidia",
    };
  }
  throw new NvidiaImageError(
    "no_image",
    "NVIDIA returned no image (the prompt may have been filtered) — try different wording.",
  );
}

/** Text-to-image via FLUX.1-schnell (the solid free-credits path). */
export async function generateNvidiaImage(
  options: { prompt: string; width?: number; height?: number; timeoutMs?: number },
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<NvidiaImageResult> {
  return callNvidiaImage(
    nvidiaImageModel(env),
    {
      prompt: options.prompt,
      width: options.width ?? 1024,
      height: options.height ?? 1024,
    },
    env,
    fetchFn,
    options.timeoutMs,
  );
}

/**
 * Single-image edit via FLUX.1-kontext-dev. `image` is a data URL, raw
 * base64 + mime, or a Buffer + mime; it is sent as
 * data:<mime>;base64,<b64> (standard NIM format — see the unverified
 * hosted-preview caveat at the top of this file). Optional fields are
 * only sent when explicitly provided; nothing is invented.
 */
export async function editNvidiaImage(
  options: {
    prompt: string;
    image: string | NvidiaInputImage | { buffer: Buffer; mimeType: string };
    width?: number;
    height?: number;
    cfgScale?: number;
    aspectRatio?: string;
    samples?: number;
    steps?: number;
    timeoutMs?: number;
  },
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<NvidiaImageResult> {
  let imageDataUrl: string;
  if (typeof options.image === "string") {
    imageDataUrl = options.image;
  } else if ("buffer" in options.image) {
    imageDataUrl = `data:${options.image.mimeType};base64,${options.image.buffer.toString("base64")}`;
  } else {
    imageDataUrl = `data:${options.image.mimeType};base64,${options.image.base64}`;
  }
  const body: Record<string, unknown> = {
    prompt: options.prompt.slice(0, KONTEXT_PROMPT_MAX),
    image: imageDataUrl,
  };
  if (options.width !== undefined) body.width = options.width;
  if (options.height !== undefined) body.height = options.height;
  if (options.cfgScale !== undefined) body.cfg_scale = options.cfgScale;
  if (options.aspectRatio !== undefined) body.aspect_ratio = options.aspectRatio;
  if (options.samples !== undefined) body.samples = options.samples;
  if (options.steps !== undefined) body.steps = options.steps;
  return callNvidiaImage(nvidiaImageEditModel(env), body, env, fetchFn, options.timeoutMs);
}

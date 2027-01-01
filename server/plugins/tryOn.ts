/**
 * Virtual Try-On adapter (Legz & Co's own feature).
 *
 * Modes, decided server-side from env presence only (values never returned).
 * Provider chain (Randy, Jan 1 2027 — NVIDIA free key first):
 * - Demo (default, no provider env): returns a clearly labeled demo result.
 *   The client composites the garment over the customer's photo locally;
 *   the photo is never uploaded or stored in this mode.
 * - AI 1. NVIDIA (NVIDIA_API_KEY / NVIDIA_NIM_API_KEY set, edit enabled):
 *   FLUX.1-kontext-dev SINGLE-image edit of the person photo, garment
 *   described in the prompt from the catalog name/color/size — unlike
 *   Gemini it never sees the garment image, so exact artwork/text
 *   fidelity is weaker. Free trial credits (amount unpublished,
 *   prototyping terms). ⚠️ Hosted-preview kontext editing of real photos
 *   is UNVERIFIED (NVIDIA docs limit the preview to predefined example
 *   images); failures fall through to Gemini/generic when configured,
 *   else surface honestly. NVIDIA_IMAGE_EDIT_ENABLED=0 skips this step.
 * - AI 2. Gemini (GEMINI_API_KEY or GOOGLE_API_KEY set): multi-image
 *   edit — person photo (image 1) + garment image (image 2) + prompt via
 *   server/_core/geminiImage.ts (~$0.039/render, no free tier).
 * - AI 3. Generic fallback (TRYON_PROVIDER_URL + TRYON_PROVIDER_API_KEY):
 *   POSTs JSON { garmentImageUrl, personImageBase64, mimeType, size,
 *   color } with a Bearer key, expecting { imageUrl }.
 * The uploaded photo is passed through for generation only; nothing is
 * persisted. A provider failure never falls back to a fake "AI" image;
 * the rendering provider is reported in result metadata (`provider`).
 * AI renders count once against the store-wide daily image cap
 * (IMAGE_DAILY_LIMIT_GLOBAL, alias GEMINI_IMAGE_DAILY_LIMIT_GLOBAL,
 * default 100/day). Demo never consumes it.
 */
import { TRPCError } from "@trpc/server";
import {
  TRYON_DEMO_LABEL,
  TRYON_PREVIEW_LABEL,
  isTryOnSize,
  isTryOnStockPose,
  photoBytesMatchMime,
  validateTryOnPhoto,
  type TryOnSize,
} from "@shared/tryOn";
import type { PluginId, PluginMode } from "@shared/plugins";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  GeminiImageError,
  geminiImageConfigured,
  generateGeminiImage,
  type GeminiInputImage,
} from "../_core/geminiImage";
import {
  NvidiaImageError,
  editNvidiaImage,
  nvidiaImageConfigured,
  nvidiaImageEditEnabled,
} from "../_core/nvidiaImage";
import { assertImageDailyBudget } from "../rateLimit";

export interface TryOnRequest {
  garmentName: string;
  garmentImageUrl: string;
  size: TryOnSize;
  color?: string;
  consent: boolean;
  person:
    | { kind: "upload"; mimeType: string; base64: string }
    | { kind: "stock"; poseId: string };
}

export interface TryOnResult {
  mode: "demo-composite" | "ai";
  /** Which provider in the chain rendered ("demo" = in-browser composite). */
  provider: "nvidia" | "gemini" | "generic" | "demo";
  /** Only set for a real provider render. Demo has no server image. */
  imageUrl: string | null;
  label: string;
  garmentName: string;
  size: TryOnSize;
  color: string | null;
}

export function tryOnGenericProviderConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.TRYON_PROVIDER_URL?.trim() && env.TRYON_PROVIDER_API_KEY?.trim());
}

/**
 * AI renders available via the chain: NVIDIA edit (key set + edit
 * enabled), Gemini, or the generic provider. NVIDIA key with editing
 * disabled does not count here — try-on would have nothing to render
 * with, so it stays honest demo unless another provider is set.
 */
export function tryOnAiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    (nvidiaImageConfigured(env) && nvidiaImageEditEnabled(env)) ||
    geminiImageConfigured(env) ||
    tryOnGenericProviderConfigured(env)
  );
}

const GARMENT_MIME: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
};

/**
 * Load garment bytes for Gemini multi-image input. Store images live at
 * /products/<file> (client/public in dev, dist/public in production);
 * only a plain filename is accepted, so no path traversal. Public https
 * garment URLs are fetched with a size cap. Anything else throws.
 */
export async function loadGarmentImage(
  garmentImageUrl: string,
  fetchFn: typeof fetch = fetch,
): Promise<GeminiInputImage> {
  if (garmentImageUrl.startsWith("/products/")) {
    const file = path.basename(garmentImageUrl);
    const mimeType = GARMENT_MIME[path.extname(file).toLowerCase()];
    if (!mimeType || file !== garmentImageUrl.slice("/products/".length)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a garment from the shop first." });
    }
    for (const dir of ["dist/public/products", "client/public/products"]) {
      try {
        const bytes = await readFile(path.join(process.cwd(), dir, file));
        return { mimeType, base64: bytes.toString("base64") };
      } catch { /* try next location */ }
    }
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "That garment image could not be loaded — try another product.",
    });
  }
  let url: URL;
  try { url = new URL(garmentImageUrl); } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a garment from the shop first." });
  }
  if (url.protocol !== "https:") {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a garment from the shop first." });
  }
  const res = await fetchFn(url.toString()).catch(() => null);
  const contentType = res?.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
  if (!res?.ok || !contentType.startsWith("image/")) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "That garment image could not be loaded — try another product.",
    });
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "That garment image could not be loaded — try another product.",
    });
  }
  return { mimeType: contentType, base64: bytes.toString("base64") };
}

export function tryOnGeminiPrompt(input: TryOnRequest): string {
  const color = input.color ? ` in ${input.color}` : "";
  return [
    `Put the garment from image 2 (${input.garmentName}${color}, size ${input.size}) onto the person in image 1, worn naturally with a realistic fit, drape, and lighting that matches image 1.`,
    "Preserve the person's face, body, pose, and the background of image 1 exactly.",
    "Reproduce the garment's exact design, artwork, text, and colors from image 2 — do not change, add, or remove any text or design elements.",
    "Photorealistic result, same framing as image 1.",
  ].join(" ");
}

/**
 * NVIDIA kontext prompt: single-image edit of the person photo. The
 * garment image is NOT sent (kontext takes one image), so the garment
 * is described from catalog data — exact artwork/text fidelity is
 * weaker than the Gemini two-image path. Documented in owner guidance.
 */
export function tryOnNvidiaPrompt(input: TryOnRequest): string {
  const color = input.color ? ` in ${input.color}` : "";
  return [
    `Edit this photo so the person is wearing the "${input.garmentName}"${color}, size ${input.size}, worn naturally with a realistic fit, drape, and lighting that matches the photo.`,
    "Preserve the person's face, body, pose, and the background exactly.",
    "Photorealistic result, same framing as the original photo.",
  ].join(" ");
}

/** Customer surface needs AUTO; DRAFT is admin/owner preview only; OFF blocks all. */
export function assertTryOnUsable(
  modes: Record<PluginId, PluginMode>,
  role: string | null | undefined,
): void {
  const mode = modes.virtual_try_on ?? "OFF";
  if (mode === "OFF") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Virtual Try-On is switched off." });
  }
  if (mode === "DRAFT" && role !== "management_admin" && role !== "super_admin") {
    throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Virtual Try-On is not switched on for customers yet." });
  }
}

export function validateTryOnRequest(input: TryOnRequest): void {
  if (input.consent !== true) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Please confirm this is your photo or you have permission to use it." });
  }
  if (!isTryOnSize(input.size)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a size first." });
  }
  if (input.person.kind === "stock") {
    if (!isTryOnStockPose(input.person.poseId)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a model pose first." });
    }
    return;
  }
  // Upload: base64 length cap first (5 MB -> ~6.7M chars), then real bytes.
  if (input.person.base64.length > 7_000_000) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Photo is over 5 MB — use a smaller one." });
  }
  let bytes: Buffer;
  try {
    bytes = Buffer.from(input.person.base64, "base64");
  } catch {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That photo could not be read — try another." });
  }
  const err = validateTryOnPhoto({ mimeType: input.person.mimeType, byteLength: bytes.length });
  if (err) throw new TRPCError({ code: "BAD_REQUEST", message: err });
  if (!photoBytesMatchMime(input.person.mimeType, bytes)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "That file is not a JPG, PNG, or WebP photo." });
  }
}

export async function generateTryOn(
  modes: Record<PluginId, PluginMode>,
  role: string | null | undefined,
  input: TryOnRequest,
  env: NodeJS.ProcessEnv = process.env,
  fetchFn: typeof fetch = fetch,
): Promise<TryOnResult> {
  assertTryOnUsable(modes, role);
  validateTryOnRequest(input);

  if (!tryOnAiConfigured(env)) {
    return {
      mode: "demo-composite",
      provider: "demo",
      imageUrl: null,
      label: TRYON_DEMO_LABEL,
      garmentName: input.garmentName,
      size: input.size,
      color: input.color ?? null,
    };
  }

  if (input.person.kind !== "upload") {
    // Stock poses have no person photo to send a provider; stay honest demo.
    return {
      mode: "demo-composite",
      provider: "demo",
      imageUrl: null,
      label: TRYON_DEMO_LABEL,
      garmentName: input.garmentName,
      size: input.size,
      color: input.color ?? null,
    };
  }

  // AI render from here on: store-wide daily cap, counted once even if
  // the chain falls through (NVIDIA free credits -> Gemini ~$0.039).
  assertImageDailyBudget(1, env);

  // 1. NVIDIA kontext edit (free credits) when key set + edit enabled.
  if (nvidiaImageConfigured(env) && nvidiaImageEditEnabled(env)) {
    try {
      const result = await editNvidiaImage(
        {
          prompt: tryOnNvidiaPrompt(input),
          image: { mimeType: input.person.mimeType, base64: input.person.base64 },
        },
        env,
        fetchFn,
      );
      return {
        mode: "ai",
        provider: "nvidia",
        imageUrl: result.dataUrl,
        label: TRYON_PREVIEW_LABEL,
        garmentName: input.garmentName,
        size: input.size,
        color: input.color ?? null,
      };
    } catch (error) {
      const hasFallback = geminiImageConfigured(env) || tryOnGenericProviderConfigured(env);
      if (!(error instanceof NvidiaImageError) || !hasFallback) {
        // No fallback: surface the honest failure, never fake AI.
        if (error instanceof NvidiaImageError && error.kind === "quota") {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "AI try-on is busy right now — try again later. Your photo was not stored." });
        }
        throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Try-on preview failed. Your photo was not stored — try again." });
      }
      // Fall through: spent free credits or the unverified kontext
      // preview endpoint rejecting a real photo must not dead-end the
      // customer when Gemini/generic is configured.
    }
  }

  // 2. Gemini multi-image edit (paid fallback).
  if (geminiImageConfigured(env)) {
    const garment = await loadGarmentImage(input.garmentImageUrl, fetchFn);
    try {
      const result = await generateGeminiImage(
        {
          prompt: tryOnGeminiPrompt(input),
          images: [
            { mimeType: input.person.mimeType, base64: input.person.base64 },
            garment,
          ],
        },
        env,
        fetchFn,
      );
      return {
        mode: "ai",
        provider: "gemini",
        imageUrl: result.dataUrl,
        label: TRYON_PREVIEW_LABEL,
        garmentName: input.garmentName,
        size: input.size,
        color: input.color ?? null,
      };
    } catch (error) {
      if (error instanceof GeminiImageError && error.kind === "quota") {
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "AI try-on is busy right now — try again later. Your photo was not stored." });
      }
      throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Try-on preview failed. Your photo was not stored — try again." });
    }
  }

  let response: Response;
  try {
    response = await fetchFn(env.TRYON_PROVIDER_URL!.trim(), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${env.TRYON_PROVIDER_API_KEY!.trim()}`,
      },
      body: JSON.stringify({
        garmentImageUrl: input.garmentImageUrl,
        personImageBase64: input.person.base64,
        mimeType: input.person.mimeType,
        size: input.size,
        color: input.color ?? null,
      }),
    });
  } catch {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Try-on preview failed. Your photo was not stored — try again." });
  }
  if (!response.ok) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Try-on preview failed. Your photo was not stored — try again." });
  }
  const data = (await response.json().catch(() => null)) as { imageUrl?: unknown } | null;
  if (!data || typeof data.imageUrl !== "string" || !data.imageUrl.startsWith("https://")) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Try-on preview failed. Your photo was not stored — try again." });
  }
  return {
    mode: "ai",
    provider: "generic",
    imageUrl: data.imageUrl,
    label: TRYON_PREVIEW_LABEL,
    garmentName: input.garmentName,
    size: input.size,
    color: input.color ?? null,
  };
}

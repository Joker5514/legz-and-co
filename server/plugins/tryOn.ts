/**
 * Virtual Try-On adapter (Legz & Co's own feature).
 *
 * Modes, decided server-side from env presence only (values never returned):
 * - Demo (default, no provider env): returns a clearly labeled demo result.
 *   The client composites the garment over the customer's photo locally;
 *   the photo is never uploaded or stored in this mode.
 * - AI (TRYON_PROVIDER_URL + TRYON_PROVIDER_API_KEY set): POSTs JSON to the
 *   provider endpoint — { garmentImageUrl, personImageBase64, mimeType,
 *   size, color } with a Bearer key — expecting { imageUrl } back. The
 *   uploaded photo is passed through for generation only; nothing is
 *   persisted by this server. A provider failure throws explicitly; it
 *   never falls back to a fake "AI" image.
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
  /** Only set for a real provider render. Demo has no server image. */
  imageUrl: string | null;
  label: string;
  garmentName: string;
  size: TryOnSize;
  color: string | null;
}

export function tryOnAiConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.TRYON_PROVIDER_URL?.trim() && env.TRYON_PROVIDER_API_KEY?.trim());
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
      imageUrl: null,
      label: TRYON_DEMO_LABEL,
      garmentName: input.garmentName,
      size: input.size,
      color: input.color ?? null,
    };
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
    imageUrl: data.imageUrl,
    label: TRYON_PREVIEW_LABEL,
    garmentName: input.garmentName,
    size: input.size,
    color: input.color ?? null,
  };
}

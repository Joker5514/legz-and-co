/**
 * Virtual Try-On contracts (Legz & Co's own feature, Jan 1 2027).
 *
 * Two honest modes:
 * - "demo-composite": no AI provider configured. The customer's photo never
 *   leaves their browser; the garment image is overlaid locally with
 *   adjustable position/scale and clearly labeled a demo preview.
 * - "ai": a provider adapter is configured server-side (env names only in
 *   docs; values never in code/chat). Result is still labeled approximate.
 *
 * Nothing here fakes AI output. Pure helpers so client + server + tests
 * share one validation/geometry contract.
 */

export const TRYON_MAX_PHOTO_BYTES = 5 * 1024 * 1024; // 5 MB
export const TRYON_PHOTO_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export type TryOnPhotoMime = (typeof TRYON_PHOTO_MIME_TYPES)[number];

export const TRYON_SIZES = ["S", "M", "L", "XL", "2XL", "3XL"] as const;
export type TryOnSize = (typeof TRYON_SIZES)[number];

/** Garment overlay width as % of the person frame, per chosen size. */
export const TRYON_SIZE_SCALE: Record<TryOnSize, number> = {
  S: 52, M: 58, L: 64, XL: 70, "2XL": 76, "3XL": 82,
};

export interface TryOnStockPose {
  id: string;
  label: string;
  /** Inline SVG silhouette (data URI built by the page); no third-party photo. */
  description: string;
}

export const TRYON_STOCK_POSES: TryOnStockPose[] = [
  { id: "front", label: "Front pose", description: "Standing, facing the camera" },
  { id: "relaxed", label: "Relaxed pose", description: "Standing, arms relaxed" },
  { id: "close", label: "Close-up", description: "Chest-up framing" },
];

export function isTryOnSize(v: unknown): v is TryOnSize {
  return typeof v === "string" && (TRYON_SIZES as readonly string[]).includes(v);
}
export function isTryOnStockPose(v: unknown): boolean {
  return typeof v === "string" && TRYON_STOCK_POSES.some((p) => p.id === v);
}

/** Validate an uploaded photo's declared type/size. Returns error or null. */
export function validateTryOnPhoto(input: { mimeType: string; byteLength: number }): string | null {
  if (!(TRYON_PHOTO_MIME_TYPES as readonly string[]).includes(input.mimeType)) {
    return "Use a JPG, PNG, or WebP photo.";
  }
  if (!Number.isFinite(input.byteLength) || input.byteLength <= 0) return "That photo looks empty — try another.";
  if (input.byteLength > TRYON_MAX_PHOTO_BYTES) return "Photo is over 5 MB — use a smaller one.";
  return null;
}

/** Magic-byte check so a renamed non-image can't pass as a photo. */
export function photoBytesMatchMime(mimeType: string, bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (mimeType === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mimeType === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mimeType === "image/webp") {
    const riff = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
    const webp = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
    return riff === "RIFF" && webp === "WEBP";
  }
  return false;
}

export interface TryOnOverlay {
  /** Garment width, % of frame width. */
  widthPct: number;
  /** Garment center X, % of frame width. */
  centerXPct: number;
  /** Garment top, % of frame height. */
  topPct: number;
  opacity: number;
}

export function defaultTryOnOverlay(size: TryOnSize): TryOnOverlay {
  return { widthPct: TRYON_SIZE_SCALE[size], centerXPct: 50, topPct: 22, opacity: 0.96 };
}

export function clampTryOnOverlay(o: TryOnOverlay): TryOnOverlay {
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Number.isFinite(n) ? n : lo));
  return {
    widthPct: clamp(o.widthPct, 20, 110),
    centerXPct: clamp(o.centerXPct, 0, 100),
    topPct: clamp(o.topPct, -10, 80),
    opacity: clamp(o.opacity, 0.3, 1),
  };
}

export const TRYON_PREVIEW_LABEL = "AI preview — fit and colors are approximate";
export const TRYON_DEMO_LABEL = "Demo preview — garment overlaid on your photo in your browser. Not an AI render; fit and colors are approximate";
export const TRYON_CONSENT_TEXT = "This is my photo, or I have permission to use it";
export const TRYON_PRIVACY_TEXT =
  "Your photo stays in your browser for the demo preview and is not stored. If AI try-on is switched on, your photo is sent only to generate your preview and is not kept or shared by Legz & Co.";

/**
 * API base resolution for web / PWA / Capacitor.
 *
 * Web + PWA run same-origin: VITE_API_BASE_URL is unset and every URL stays
 * relative ("/api/trpc"), exactly as before. The native Capacitor build has
 * no server of its own, so it is built with VITE_API_BASE_URL=https://<host>
 * and tRPC, the login route, and server-relative asset URLs are resolved
 * against that host. Only http(s) bases are accepted; anything else falls
 * back to same-origin rather than sending auth cookies somewhere odd.
 */
export function normalizeApiBase(raw: string | undefined | null): string {
  const value = (raw ?? "").trim().replace(/\/+$/, "");
  if (!value) return "";
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return "";
    return url.origin + (url.pathname === "/" ? "" : url.pathname.replace(/\/+$/, ""));
  } catch {
    return "";
  }
}

export const API_BASE_URL = normalizeApiBase(
  (import.meta as any)?.env?.VITE_API_BASE_URL as string | undefined,
);

/** "/api/trpc" -> "https://host/api/trpc" in the native build, unchanged on web. */
export function apiUrl(path: string, base: string = API_BASE_URL): string {
  if (!path.startsWith("/")) return path;
  return base ? base + path : path;
}

/**
 * Resolve a server-relative asset/image URL ("/products/tee.jpg") against the
 * API host in the native build. Absolute http(s), data: and blob: URLs pass
 * through; protocol-relative and script URLs are dropped to "".
 */
export function resolveAssetUrl(
  url: string | null | undefined,
  base: string = API_BASE_URL,
): string {
  const raw = String(url ?? "").trim();
  if (!raw) return "";
  if (/^(data:image\/|blob:)/i.test(raw)) return raw;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return "";
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return "";
  if (raw.startsWith("/")) return base ? base + raw : raw;
  return base ? `${base}/${raw}` : `/${raw}`;
}

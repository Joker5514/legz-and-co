import { isProductionLikeEnv } from "../nodeEnv";
import type { NextFunction, Request, Response } from "express";

/** Header the SPA sends on every tRPC request (H4). Cross-site forms cannot set it. */
export const CSRF_HEADER = "x-legz-csrf";

function hostOf(value: string | undefined): string | null {
  if (!value) return null;
  try { return new URL(value).host.toLowerCase(); } catch { return null; }
}

/**
 * H4: CSRF guard for state-changing tRPC calls.
 * - POST must carry the custom header (a cross-site HTML form or no-cors
 *   fetch cannot add it without a CORS preflight, which this server never
 *   grants).
 * - When the browser sends Origin, it must match this host or an origin in
 *   APP_ORIGINS (comma-separated).
 */
export function csrfGuard(env: NodeJS.ProcessEnv = process.env) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "POST") return next();
    if (req.header(CSRF_HEADER) !== "1") {
      return res.status(403).json({ error: "CSRF check failed" });
    }
    const origin = req.header("origin");
    if (origin) {
      const originHost = hostOf(origin);
      const allowed = new Set<string>();
      const selfHost = (req.header("x-forwarded-host") ?? req.header("host") ?? "").split(",")[0].trim().toLowerCase();
      if (selfHost) allowed.add(selfHost);
      for (const o of (env.APP_ORIGINS ?? "").split(",")) { const h = hostOf(o.trim()); if (h) allowed.add(h); }
      if (!originHost || !allowed.has(originHost)) {
        return res.status(403).json({ error: "Origin not allowed" });
      }
    }
    return next();
  };
}

/** Baseline security headers incl. CSP (frame-ancestors none). */
export function securityHeaders(env: NodeJS.ProcessEnv = process.env) {
  const prod = isProductionLikeEnv(env);
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader("Content-Security-Policy", [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: blob: https:",
      "media-src 'self' data: blob:",
      "connect-src 'self' https:",
      "frame-ancestors 'none'",
      "base-uri 'self'",
      "form-action 'self' https://connect.squareup.com https://squareup.com",
      "object-src 'none'",
    ].join("; "));
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (prod) res.setHeader("Strict-Transport-Security", "max-age=15552000; includeSubDomains");
    res.removeHeader("X-Powered-By");
    next();
  };
}

// Whole-word placeholder markers only, so a random secret that happens to
// contain "dev" or "test" inside it is not rejected.
const PLACEHOLDER = /(^|[^a-z0-9])(change[-_ ]?me|changeme|example|placeholder|your[-_ ]?secret|secret|xxx+|dev|test)([^a-z0-9]|$)/i;
const MIN_DISTINCT_CHARS = 12;
/**
 * M10: refuse to start in production with a missing, short or placeholder
 * session secret (anyone who knows it can mint an owner session).
 */
export function validateServerSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  const secret = env.JWT_SECRET ?? "";
  if (secret.length < 32) problems.push("JWT_SECRET must be at least 32 characters of random data");
  else if (PLACEHOLDER.test(secret)) problems.push("JWT_SECRET looks like a placeholder; generate a random value");
  else if (new Set(secret).size < MIN_DISTINCT_CHARS) problems.push("JWT_SECRET has too little variety to be random; generate a random value");
  return problems;
}

/**
 * Browser-bound OAuth state (audit High). The old state was
 * btoa(redirectUri) — predictable and identical for every user, so an
 * attacker could complete a login as themselves in the victim's browser
 * (login CSRF / session fixation).
 *
 * Now /api/oauth/login mints a crypto-random nonce, stores it in an
 * httpOnly cookie, and embeds it in the state sent to the portal. The
 * callback only proceeds when the state nonce matches the cookie in
 * THIS browser (constant-time compare), then clears the cookie so a
 * state cannot be replayed.
 */
import { randomBytes, timingSafeEqual } from "crypto";

export const OAUTH_STATE_COOKIE = "legz_oauth_state";
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface OAuthStatePayload {
  /** redirectUri the portal must send the code back to. */
  r: string;
  /** Browser-binding nonce; must match the httpOnly cookie. */
  n: string;
}

export function newOAuthNonce(): string {
  return randomBytes(32).toString("base64url");
}

export function encodeOAuthState(redirectUri: string, nonce: string): string {
  const payload: OAuthStatePayload = { r: redirectUri, n: nonce };
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

/** Parse a state value; returns null for anything malformed/legacy. */
export function decodeOAuthState(state: string): OAuthStatePayload | null {
  try {
    const parsed = JSON.parse(Buffer.from(state, "base64url").toString("utf8"));
    if (
      parsed &&
      typeof parsed.r === "string" &&
      typeof parsed.n === "string" &&
      parsed.n.length >= 32
    ) {
      return { r: parsed.r, n: parsed.n };
    }
    return null;
  } catch {
    return null;
  }
}

export function oauthNonceMatches(
  stateNonce: string | undefined,
  cookieNonce: string | undefined,
): boolean {
  if (!stateNonce || !cookieNonce) return false;
  const a = Buffer.from(stateNonce);
  const b = Buffer.from(cookieNonce);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * The redirectUri inside state is attacker-controllable, so it must be
 * exactly this app's callback on an expected host — never an arbitrary
 * URL handed to the token exchange.
 */
export function isExpectedRedirectUri(
  redirectUri: string,
  expectedHosts: string[],
): boolean {
  let url: URL;
  try {
    url = new URL(redirectUri);
  } catch {
    return false;
  }
  if (url.pathname !== "/api/oauth/callback") return false;
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const hosts = new Set(expectedHosts.map((h) => h.trim().toLowerCase()).filter(Boolean));
  return hosts.has(url.host.toLowerCase());
}

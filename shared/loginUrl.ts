/**
 * H7: building the OAuth login URL must never throw. With
 * VITE_OAUTH_PORTAL_URL unset, the old code ran new URL("undefined/app-auth")
 * at render time and blanked every route.
 */
export function buildLoginUrl(
  oauthPortalUrl: string | undefined | null,
  appId: string | undefined | null,
  origin: string,
  state: string | undefined | null
): string | null {
  // State must be the server-minted, browser-bound nonce (see
  // server/_core/oauthState.ts). Never fabricate one client-side:
  // a predictable state is a login-CSRF hole.
  if (!oauthPortalUrl || !appId || !state) return null;
  let url: URL;
  try {
    url = new URL(oauthPortalUrl.replace(/\/$/, "") + "/app-auth");
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const redirectUri = origin + "/api/oauth/callback";
  url.searchParams.set("appId", appId);
  url.searchParams.set("redirectUri", redirectUri);
  url.searchParams.set("state", state);
  url.searchParams.set("type", "signIn");
  return url.toString();
}

/** Where to send the user when sign-in is not configured for this build. */
export const LOGIN_UNAVAILABLE_PATH = "/?signin=unavailable";

import { COOKIE_NAME, SESSION_TTL_MS } from "@shared/const";
import { buildLoginUrl } from "@shared/loginUrl";
import { parse as parseCookieHeader } from "cookie";
import type { Express, Request, Response } from "express";
import * as db from "../db";
import { safeError } from "../logRedact";
import { rateLimited } from "../rateLimit";
import { getSessionCookieOptions } from "./cookies";
import { ENV } from "./env";
import {
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_MS,
  decodeOAuthState,
  encodeOAuthState,
  isExpectedRedirectUri,
  newOAuthNonce,
  oauthNonceMatches,
} from "./oauthState";
import { sdk } from "./sdk";

function getQueryParam(req: Request, key: string): string | undefined {
  const value = req.query[key];
  return typeof value === "string" ? value : undefined;
}

function requestHost(req: Request): string {
  const forwarded = req.headers["x-forwarded-host"];
  const raw = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return (raw ?? req.headers.host ?? "").split(",")[0].trim().toLowerCase();
}

function expectedHosts(req: Request): string[] {
  const hosts = [requestHost(req)];
  for (const value of [process.env.PUBLIC_BASE_URL, process.env.VITE_FRONTEND_URL]) {
    if (!value) continue;
    try { hosts.push(new URL(value).host.toLowerCase()); } catch { /* ignore */ }
  }
  return hosts;
}

function requestOrigin(req: Request): string {
  const publicBase = process.env.PUBLIC_BASE_URL?.trim();
  if (publicBase) {
    try { return new URL(publicBase).origin; } catch { /* fall through */ }
  }
  const protoHeader = req.headers["x-forwarded-proto"];
  const proto = (Array.isArray(protoHeader) ? protoHeader[0] : protoHeader)
    ?.split(",")[0].trim().toLowerCase();
  return `${proto === "https" ? "https" : req.protocol}://${requestHost(req)}`;
}

export function registerOAuthRoutes(app: Express) {
  /**
   * Start sign-in: mint a crypto-random state nonce, bind it to this
   * browser with an httpOnly cookie, then redirect to the portal.
   */
  app.get("/api/oauth/login", (req: Request, res: Response) => {
    if (rateLimited(`oauth-login:${req.ip ?? "unknown"}`, 30)) {
      res.status(429).json({ error: "Too many sign-in attempts; wait a minute" });
      return;
    }
    const origin = requestOrigin(req);
    const nonce = newOAuthNonce();
    const state = encodeOAuthState(`${origin}/api/oauth/callback`, nonce);
    const url = buildLoginUrl(process.env.VITE_OAUTH_PORTAL_URL, ENV.appId, origin, state);
    if (!url) {
      res.redirect(302, "/?signin=unavailable");
      return;
    }
    const cookieOptions = getSessionCookieOptions(req);
    res.cookie(OAUTH_STATE_COOKIE, nonce, {
      ...cookieOptions,
      path: "/api/oauth",
      maxAge: OAUTH_STATE_TTL_MS,
    });
    res.redirect(302, url);
  });

  app.get("/api/oauth/callback", async (req: Request, res: Response) => {
    if (rateLimited(`oauth-callback:${req.ip ?? "unknown"}`, 30)) {
      res.status(429).json({ error: "Too many sign-in attempts; wait a minute" });
      return;
    }
    const code = getQueryParam(req, "code");
    const state = getQueryParam(req, "state");
    if (!code || !state) {
      res.status(400).json({ error: "code and state are required" });
      return;
    }
    // Browser binding: state nonce must match the httpOnly cookie set by
    // /api/oauth/login in THIS browser. One-time: clear it now, whatever
    // happens next, so a captured state cannot be replayed.
    const cookies = parseCookieHeader(req.headers.cookie ?? "");
    const payload = decodeOAuthState(state);
    const cookieOptions = getSessionCookieOptions(req);
    res.clearCookie(OAUTH_STATE_COOKIE, { ...cookieOptions, path: "/api/oauth" });
    if (
      !payload ||
      !oauthNonceMatches(payload.n, cookies[OAUTH_STATE_COOKIE]) ||
      !isExpectedRedirectUri(payload.r, expectedHosts(req))
    ) {
      res.status(400).json({ error: "Invalid or expired sign-in state; please sign in again" });
      return;
    }
    try {
      const tokenResponse = await sdk.exchangeCodeForToken(code, state);
      const userInfo = await sdk.getUserInfo(tokenResponse.accessToken);
      if (!userInfo.openId) {
        res.status(400).json({ error: "openId missing from user info" });
        return;
      }
      await db.upsertUser({
        openId: userInfo.openId,
        name: userInfo.name || null,
        email: userInfo.email ?? null,
        loginMethod: userInfo.loginMethod ?? userInfo.platform ?? null,
        lastSignedIn: new Date(),
      });
      const sessionToken = await sdk.createSessionToken(userInfo.openId, {
        name: userInfo.name || "",
        expiresInMs: SESSION_TTL_MS,
      });
      res.cookie(COOKIE_NAME, sessionToken, { ...cookieOptions, maxAge: SESSION_TTL_MS });
      res.redirect(302, "/");
    } catch (error) {
      console.error("[OAuth] Callback failed", safeError(error));
      res.status(500).json({ error: "OAuth callback failed" });
    }
  });
}

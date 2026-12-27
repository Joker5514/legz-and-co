import { describe, expect, it, vi } from "vitest";
import { csrfGuard, validateServerSecrets, CSRF_HEADER } from "./_core/security";
import { getSessionCookieOptions } from "./_core/cookies";
import { buildLoginUrl } from "../shared/loginUrl";
import { SESSION_TTL_MS } from "../shared/const";

function run(guard: ReturnType<typeof csrfGuard>, req: { method: string; headers: Record<string, string> }) {
  const res: any = { statusCode: 200, body: null, status(c: number) { this.statusCode = c; return this; }, json(b: any) { this.body = b; return this; } };
  const next = vi.fn();
  const r: any = { method: req.method, header: (n: string) => req.headers[n.toLowerCase()] };
  guard(r, res, next);
  return { res, next };
}

describe("CSRF guard (H4)", () => {
  const guard = csrfGuard({ APP_ORIGINS: "https://legz.example" } as any);
  it("rejects a cross-site form POST (no custom header)", () => {
    const { res, next } = run(guard, { method: "POST", headers: { host: "app.test", origin: "https://evil.test" } });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });
  it("rejects a foreign Origin even with the header", () => {
    const { res, next } = run(guard, { method: "POST", headers: { host: "app.test", origin: "https://evil.test", [CSRF_HEADER]: "1" } });
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
  });
  it("allows same-origin and allow-listed POSTs that carry the header", () => {
    expect(run(guard, { method: "POST", headers: { host: "app.test", origin: "https://app.test", [CSRF_HEADER]: "1" } }).next).toHaveBeenCalled();
    expect(run(guard, { method: "POST", headers: { host: "app.test", origin: "https://legz.example", [CSRF_HEADER]: "1" } }).next).toHaveBeenCalled();
    expect(run(guard, { method: "POST", headers: { host: "app.test", [CSRF_HEADER]: "1" } }).next).toHaveBeenCalled();
  });
  it("does not block GET queries", () => {
    expect(run(guard, { method: "GET", headers: {} }).next).toHaveBeenCalled();
  });
  it("issues the session cookie as SameSite=Lax", () => {
    const opts = getSessionCookieOptions({ protocol: "https", headers: {} } as any);
    expect(opts.sameSite).toBe("lax");
    expect(opts.httpOnly).toBe(true);
  });
  it("uses a 30-day session instead of one year (M4)", () => {
    expect(SESSION_TTL_MS).toBe(30 * 24 * 60 * 60 * 1000);
  });
});

describe("server secrets (M10)", () => {
  it("rejects missing, short and placeholder JWT secrets", () => {
    expect(validateServerSecrets({} as any)).toHaveLength(1);
    expect(validateServerSecrets({ JWT_SECRET: "short" } as any)).toHaveLength(1);
    expect(validateServerSecrets({ JWT_SECRET: "change-me-change-me-change-me-change-me" } as any)).toHaveLength(1);
    expect(validateServerSecrets({ JWT_SECRET: "q8Zr2LkP0vX7nM4tB1wY9cA6sD3fG5hJ" } as any)).toHaveLength(0);
    expect(validateServerSecrets({ JWT_SECRET: "your-secret-here-your-secret-here-0" } as any)).toHaveLength(1);
  });
  it("accepts random secrets that merely contain 'dev' or 'test' inside them", () => {
    expect(validateServerSecrets({ JWT_SECRET: "q8ZrdevLkP0vX7nM4tB1wtestY9cA6sD3fG5hJ" } as any)).toHaveLength(0);
  });
  it("rejects long but low-variety secrets", () => {
    expect(validateServerSecrets({ JWT_SECRET: "a".repeat(48) } as any)).toHaveLength(1);
    expect(validateServerSecrets({ JWT_SECRET: "ab".repeat(24) } as any)).toHaveLength(1);
  });
});

describe("login URL (H7)", () => {
  it("returns null instead of throwing when OAuth env is missing", () => {
    expect(() => buildLoginUrl(undefined, undefined, "https://app.test", "state")).not.toThrow();
    expect(buildLoginUrl(undefined, "app", "https://app.test", "state")).toBeNull();
    expect(buildLoginUrl("", "app", "https://app.test", "state")).toBeNull();
    expect(buildLoginUrl("not a url", "app", "https://app.test", "state")).toBeNull();
  });
  it("builds the portal URL when configured", () => {
    const u = new URL(buildLoginUrl("https://portal.test/", "app-1", "https://app.test", "nonce-123")!);
    expect(u.origin + u.pathname).toBe("https://portal.test/app-auth");
    expect(u.searchParams.get("redirectUri")).toBe("https://app.test/api/oauth/callback");
    expect(u.searchParams.get("appId")).toBe("app-1");
  });
});

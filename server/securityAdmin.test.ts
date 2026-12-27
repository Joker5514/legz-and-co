import { afterEach, describe, expect, it } from "vitest";
import { isDevelopmentEnv, isProductionLikeEnv } from "./nodeEnv";
import { isMockDemoEnabled } from "./mockGate";
import { securityHeaders } from "./_core/security";
import {
  decodeOAuthState,
  encodeOAuthState,
  isExpectedRedirectUri,
  newOAuthNonce,
  oauthNonceMatches,
} from "./_core/oauthState";
import { buildLoginUrl } from "../shared/loginUrl";
import { PUBLIC_SOURCED_PRODUCT_FIELDS } from "./db";
import { aiBudgetExhausted, rateLimited, resetRateLimitsForTests } from "./rateLimit";
import { redactSecrets, safeError } from "./logRedact";
import { assertReconnectAllowed } from "./routers/squareConnect";
import { assertDesignStudioCustomerUsable, isSafePreviewUrl } from "./routers/plugins";
import { DEFAULT_PLUGIN_MODES } from "@shared/plugins";
import { roleForOpenId } from "@shared/roles";

afterEach(() => resetRateLimitsForTests());

describe("NODE_ENV fail-closed", () => {
  it("only explicit development/test are non-production", () => {
    for (const v of [undefined, "", "production", "staging", "prod", "Production", "live"]) {
      expect(isProductionLikeEnv({ NODE_ENV: v } as NodeJS.ProcessEnv)).toBe(true);
    }
    expect(isProductionLikeEnv({ NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe(false);
    expect(isProductionLikeEnv({ NODE_ENV: "test" } as NodeJS.ProcessEnv)).toBe(false);
    expect(isDevelopmentEnv({ NODE_ENV: "staging" } as NodeJS.ProcessEnv)).toBe(false);
  });
  it("mock/demo cannot enable outside development/test", () => {
    const flag = { ENABLE_MOCK_DEMO_ROUTES: "1" };
    expect(isMockDemoEnabled({ ...flag, NODE_ENV: "development" } as NodeJS.ProcessEnv)).toBe(true);
    for (const v of [undefined, "staging", "prod", "production"]) {
      expect(isMockDemoEnabled({ ...flag, NODE_ENV: v } as NodeJS.ProcessEnv)).toBe(false);
    }
  });
  it("HSTS is sent when NODE_ENV is unset or staging", () => {
    for (const v of [undefined, "staging", "production"]) {
      const headers: Record<string, string> = {};
      const res: any = {
        setHeader: (k: string, val: string) => { headers[k] = val; },
        removeHeader: () => undefined,
      };
      securityHeaders({ NODE_ENV: v } as NodeJS.ProcessEnv)({} as any, res, () => undefined);
      expect(headers["Strict-Transport-Security"]).toContain("max-age=");
    }
  });
});

describe("OAuth state browser binding", () => {
  it("nonce is crypto-random and state round-trips", () => {
    const a = newOAuthNonce();
    const b = newOAuthNonce();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(32);
    const state = encodeOAuthState("https://shop.test/api/oauth/callback", a);
    expect(decodeOAuthState(state)).toEqual({ r: "https://shop.test/api/oauth/callback", n: a });
  });
  it("legacy predictable state is rejected", () => {
    const legacy = Buffer.from("https://shop.test/api/oauth/callback").toString("base64");
    expect(decodeOAuthState(legacy)).toBeNull();
    expect(decodeOAuthState("garbage")).toBeNull();
  });
  it("nonce must match the browser cookie exactly", () => {
    const n = newOAuthNonce();
    expect(oauthNonceMatches(n, n)).toBe(true);
    expect(oauthNonceMatches(n, newOAuthNonce())).toBe(false);
    expect(oauthNonceMatches(n, undefined)).toBe(false);
    expect(oauthNonceMatches(undefined, n)).toBe(false);
  });
  it("redirectUri must be this app's callback on an expected host", () => {
    expect(isExpectedRedirectUri("https://shop.test/api/oauth/callback", ["shop.test"])).toBe(true);
    expect(isExpectedRedirectUri("https://evil.test/api/oauth/callback", ["shop.test"])).toBe(false);
    expect(isExpectedRedirectUri("https://shop.test/other", ["shop.test"])).toBe(false);
    expect(isExpectedRedirectUri("not a url", ["shop.test"])).toBe(false);
  });
  it("login URL refuses to fabricate state client-side", () => {
    expect(buildLoginUrl("https://portal.test", "app", "https://shop.test", null)).toBeNull();
    expect(buildLoginUrl("https://portal.test", "app", "https://shop.test", "")).toBeNull();
    const u = new URL(buildLoginUrl("https://portal.test", "app", "https://shop.test", "nonce-x")!);
    expect(u.searchParams.get("state")).toBe("nonce-x");
  });
});

describe("sourcedProducts margin leak", () => {
  it("public projection excludes sourcing economics", () => {
    for (const leaked of ["sourceUrl", "sourceMarketplace", "sourceCost", "estimatedMargin", "marginPercentage"]) {
      expect(PUBLIC_SOURCED_PRODUCT_FIELDS).not.toContain(leaked);
    }
  });
});

describe("rate limit + AI budget", () => {
  it("fixed window refuses over the limit and 0 means off", () => {
    expect(rateLimited("k", 2)).toBe(false);
    expect(rateLimited("k", 2)).toBe(false);
    expect(rateLimited("k", 2)).toBe(true);
    expect(rateLimited("off", 0)).toBe(true);
  });
  it("global AI budget exhausts and invalid env falls back", () => {
    const env = { AI_DAILY_BUDGET_GLOBAL: "2" } as NodeJS.ProcessEnv;
    expect(aiBudgetExhausted(1, env)).toBe(false);
    expect(aiBudgetExhausted(1, env)).toBe(false);
    expect(aiBudgetExhausted(1, env)).toBe(true);
    resetRateLimitsForTests();
    expect(aiBudgetExhausted(1, { AI_DAILY_BUDGET_GLOBAL: "banana" } as NodeJS.ProcessEnv)).toBe(false);
  });
});

describe("log redaction", () => {
  it("scrubs credentials, keys, JWTs and PII", () => {
    const dirty =
      "mysql://user:s3cretpw@db.host:3306/legz Authorization: Bearer abcdefghijklmnop " +
      "api_key=sk-1234567890abcdefghij token=EAAA1234567890abcdefghijklmnop " +
      "jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.signaturepart " +
      "mail heather@example.com phone 251-555-0142";
    const clean = redactSecrets(dirty);
    for (const leaked of ["s3cretpw", "abcdefghijklmnop", "sk-1234", "EAAA1234", "eyJhbGci", "heather@example.com", "251-555-0142"]) {
      expect(clean).not.toContain(leaked);
    }
  });
  it("safeError keeps name/message, drops the object", () => {
    const err = new Error("connect failed mysql://u:p@host/db");
    expect(safeError(err)).toContain("Error: connect failed");
    expect(safeError(err)).not.toContain("u:p@");
  });
});

describe("role revocation source of truth", () => {
  it("unassigned openId gets no admin role (upsert demotes to user)", () => {
    expect(roleForOpenId("gone", { developerOpenId: "dev", storeOwnerOpenId: "owner" })).toBeNull();
    expect(roleForOpenId("dev", { developerOpenId: "dev" })).toBe("super_admin");
  });
});

describe("Square reconnect gate", () => {
  const connected = async () => ({ connected: true }) as any;
  const fresh = async () => ({ connected: false }) as any;
  it("first connect is allowed for Owner", async () => {
    await expect(assertReconnectAllowed("management_admin", false, fresh)).resolves.toBeUndefined();
  });
  it("reconnect requires Developer + explicit confirmation", async () => {
    await expect(assertReconnectAllowed("management_admin", true, connected)).rejects.toThrow(/Developer/);
    await expect(assertReconnectAllowed("super_admin", false, connected)).rejects.toThrow(/Developer/);
    await expect(assertReconnectAllowed("super_admin", true, connected)).resolves.toBeUndefined();
  });
});

describe("design saveToCart module gate + preview URL safety", () => {
  it("OFF and DRAFT block customer save; AUTO+configured passes", () => {
    const env = {} as NodeJS.ProcessEnv;
    expect(() => assertDesignStudioCustomerUsable({ ...DEFAULT_PLUGIN_MODES }, env)).toThrow(/OFF|not switched on/);
    const configuredEnv = { IDEOGRAM_API_KEY: "x" } as NodeJS.ProcessEnv;
    expect(() =>
      assertDesignStudioCustomerUsable({ ...DEFAULT_PLUGIN_MODES, design_studio: "DRAFT" }, configuredEnv),
    ).toThrow(/not switched on/);
    expect(() =>
      assertDesignStudioCustomerUsable({ ...DEFAULT_PLUGIN_MODES, design_studio: "AUTO" }, configuredEnv),
    ).not.toThrow();
  });
  it("preview URLs must be public https", () => {
    expect(isSafePreviewUrl("https://cdn.example.com/a.png")).toBe(true);
    expect(isSafePreviewUrl("http://cdn.example.com/a.png")).toBe(false);
    expect(isSafePreviewUrl("https://localhost/a.png")).toBe(false);
    expect(isSafePreviewUrl("https://127.0.0.1/a.png")).toBe(false);
    expect(isSafePreviewUrl("https://192.168.1.5/a.png")).toBe(false);
    expect(isSafePreviewUrl("https://10.0.0.5/a.png")).toBe(false);
    expect(isSafePreviewUrl("not a url")).toBe(false);
  });
});

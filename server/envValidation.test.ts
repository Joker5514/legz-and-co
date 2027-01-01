import { describe, expect, it } from "vitest";
import { validateProductionEnv } from "./envValidation";

const completeProd = {
  NODE_ENV: "production",
  DATABASE_URL: "mysql://user:pass@db.example.com:3306/legz",
  JWT_SECRET: "q8Zr2LkP0vX7nM4tB1wY9cA6sD3fG5hJ9kL2mN",
  VITE_APP_ID: "app-123",
  OAUTH_SERVER_URL: "https://oauth.example.com",
  OWNER_OPEN_ID: "owner-123",
  VITE_OAUTH_PORTAL_URL: "https://portal.example.com",
  PUBLIC_BASE_URL: "https://shop.example.com",
  PAYMENT_MODE: "demo",
} as NodeJS.ProcessEnv;

describe("validateProductionEnv", () => {
  it("accepts a complete production core in demo payment mode", () => {
    expect(validateProductionEnv(completeProd)).toEqual([]);
  });

  it("names every missing required key, never values", () => {
    const problems = validateProductionEnv({ NODE_ENV: "production" } as NodeJS.ProcessEnv);
    const joined = problems.join(" ");
    for (const key of [
      "DATABASE_URL", "JWT_SECRET", "VITE_APP_ID", "OAUTH_SERVER_URL",
      "OWNER_OPEN_ID", "VITE_OAUTH_PORTAL_URL", "PUBLIC_BASE_URL", "PAYMENT_MODE",
    ]) {
      expect(joined).toContain(key);
    }
  });

  it("rejects placeholder/invalid URLs and non-mysql DATABASE_URL", () => {
    const problems = validateProductionEnv({
      ...completeProd,
      DATABASE_URL: "postgres://db.example.com/legz",
      PUBLIC_BASE_URL: "https://YOUR-DOMAIN",
      OAUTH_SERVER_URL: "http://oauth.example.com",
    });
    const joined = problems.join(" ");
    expect(joined).toContain("DATABASE_URL");
    expect(joined).toContain("PUBLIC_BASE_URL");
    expect(joined).toContain("OAUTH_SERVER_URL");
  });

  it("requires SQUARE_ENVIRONMENT when PAYMENT_MODE=square", () => {
    const problems = validateProductionEnv({ ...completeProd, PAYMENT_MODE: "square" });
    expect(problems.join(" ")).toContain("SQUARE_ENVIRONMENT");
    expect(validateProductionEnv({
      ...completeProd, PAYMENT_MODE: "square", SQUARE_ENVIRONMENT: "sandbox",
    })).toEqual([]);
  });

  it("requires SQUARE_MERCHANT_ID for production Square payments", () => {
    const problems = validateProductionEnv({
      ...completeProd, PAYMENT_MODE: "square", SQUARE_ENVIRONMENT: "production",
    });
    expect(problems.join(" ")).toContain("SQUARE_MERCHANT_ID");
    expect(validateProductionEnv({
      ...completeProd, PAYMENT_MODE: "square", SQUARE_ENVIRONMENT: "production",
      SQUARE_MERCHANT_ID: "merchant1",
    }).join(" ")).not.toContain("SQUARE_MERCHANT_ID is required");
  });

  it("Square connect is all-or-nothing with a real 32-byte key", () => {
    const partial = validateProductionEnv({
      ...completeProd, SQUARE_OAUTH_CLIENT_ID: "sq0idp-x",
    });
    expect(partial.join(" ")).toContain("Square connect is partially configured");
    expect(partial.join(" ")).toContain("SQUARE_TOKEN_ENCRYPTION_KEY");

    const badKey = validateProductionEnv({
      ...completeProd,
      SQUARE_OAUTH_CLIENT_ID: "sq0idp-x",
      SQUARE_OAUTH_CLIENT_SECRET: "secret-value",
      SQUARE_OAUTH_REDIRECT_URI: "https://shop.example.com/owner/switch",
      SQUARE_TOKEN_ENCRYPTION_KEY: "too-short",
    });
    expect(badKey.join(" ")).toContain("32-byte");
    expect(badKey.join(" ")).not.toContain("secret-value");

    expect(validateProductionEnv({
      ...completeProd,
      SQUARE_OAUTH_CLIENT_ID: "sq0idp-x",
      SQUARE_OAUTH_CLIENT_SECRET: "secret-value",
      SQUARE_OAUTH_REDIRECT_URI: "https://shop.example.com/owner/switch",
      SQUARE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
    })).toEqual([]);
  });

  it("Square redirect URI must be exactly /owner/switch in production", () => {
    for (const bad of [
      "https://shop.example.com/owner",
      "https://shop.example.com/owner/switch/",
      "https://shop.example.com/owner/switch?next=/",
      "https://shop.example.com/owner/switch#done",
    ]) {
      const problems = validateProductionEnv({
        ...completeProd,
        SQUARE_OAUTH_CLIENT_ID: "sq0idp-x",
        SQUARE_OAUTH_CLIENT_SECRET: "secret-value",
        SQUARE_OAUTH_REDIRECT_URI: bad,
        SQUARE_TOKEN_ENCRYPTION_KEY: Buffer.alloc(32, 7).toString("base64"),
      });
      expect(problems.join(" "), bad).toContain("exactly /owner/switch");
    }
  });

  it("optional feature groups are all-or-nothing", () => {
    const problems = validateProductionEnv({
      ...completeProd, TWILIO_ACCOUNT_SID: "ACx", RESEND_API_KEY: "re_x",
    });
    const joined = problems.join(" ");
    expect(joined).toContain("Twilio is partially configured");
    expect(joined).toContain("Resend email is partially configured");
  });

  it("refuses mock demo routes in production", () => {
    const problems = validateProductionEnv({
      ...completeProd, ENABLE_MOCK_DEMO_ROUTES: "1",
    });
    expect(problems.join(" ")).toContain("ENABLE_MOCK_DEMO_ROUTES");
  });
});

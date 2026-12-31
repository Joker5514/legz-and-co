import { describe, expect, it } from "vitest";
import { assertVariantStock } from "./pricing";
import { buildSquareAuthorizeUrl, SQUARE_OAUTH_CALLBACK_PATH } from "./squareConnect";

const KEY = Buffer.alloc(32, 7).toString("base64");
const env = {
  SQUARE_ENVIRONMENT: "sandbox",
  SQUARE_OAUTH_CLIENT_ID: "sq0idp-test",
  SQUARE_OAUTH_CLIENT_SECRET: "test-secret-value",
  SQUARE_OAUTH_REDIRECT_URI: "https://legz.example.com/owner/switch",
  SQUARE_TOKEN_ENCRYPTION_KEY: KEY,
} as NodeJS.ProcessEnv;

describe("stock overselling guard", () => {
  it("refuses checkout for a stock 0 variant", () => {
    expect(() => assertVariantStock({ productName: "Tee", variantName: "M", stock: 0, quantity: 1 }))
      .toThrow(/out of stock/i);
  });
  it("refuses quantity above available stock", () => {
    expect(() => assertVariantStock({ productName: "Tee", variantName: "M", stock: 2, quantity: 3 }))
      .toThrow(/only 2/i);
  });
  it("allows in-stock variant at or below stock", () => {
    expect(() => assertVariantStock({ productName: "Tee", variantName: "M", stock: 5, quantity: 5 })).not.toThrow();
    expect(() => assertVariantStock({ productName: "Tee", variantName: "M", stock: 5, quantity: 1 })).not.toThrow();
  });
  it("allows untracked (null) stock — made-to-order variants", () => {
    expect(() => assertVariantStock({ productName: "Tee", variantName: "M", stock: null, quantity: 3 })).not.toThrow();
  });
});

describe("Square OAuth callback route alignment", () => {
  it("callback path is the real /owner/switch handler", () => {
    expect(SQUARE_OAUTH_CALLBACK_PATH).toBe("/owner/switch");
  });
  it("authorize URL uses the aligned redirect", () => {
    const url = new URL(buildSquareAuthorizeUrl({ state: "s".repeat(43), env }));
    expect(new URL(url.searchParams.get("redirect_uri")!).pathname).toBe("/owner/switch");
  });
  it("rejects a redirect URI pointing at a dead callback route", () => {
    expect(() => buildSquareAuthorizeUrl({
      state: "s".repeat(43),
      env: { ...env, SQUARE_OAUTH_REDIRECT_URI: "https://legz.example.com/admin/square/callback" },
    })).toThrow(/\/owner\/switch/);
  });
  it("rejects redirect URI with query string", () => {
    expect(() => buildSquareAuthorizeUrl({
      state: "s".repeat(43),
      env: { ...env, SQUARE_OAUTH_REDIRECT_URI: "https://legz.example.com/owner/switch?x=1" },
    })).toThrow(/\/owner\/switch/);
  });
});

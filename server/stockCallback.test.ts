import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { assertVariantStock } from "./pricing";
import { readFileSync } from "fs";
import { buildSquareAuthorizeUrl } from "./squareConnect";
import { validateProductionEnv } from "./envValidation";
import { priceItems } from "./db";

const fixture = vi.hoisted(() => {
  const previous = process.env.DATABASE_URL;
  process.env.DATABASE_URL = "mysql://test:test@127.0.0.1:1/unused_test";
  return { previous, stock: new Map<number, number | null | undefined>() };
});

vi.mock("drizzle-orm/mysql2", async (importOriginal) => {
  const actual = await importOriginal<typeof import("drizzle-orm/mysql2")>();
  const schema = await import("../drizzle/schema");
  const { MySqlDialect } = await import("drizzle-orm/mysql-core");
  const dialect = new MySqlDialect();
  return {
    ...actual,
    drizzle: () => ({
      select: () => ({
        from: (table: unknown) => ({
          where: (condition: any) => ({
            limit: async () => {
              if (table === schema.products) {
                return [{ id: 1, name: "Tee", basePrice: "20.00", status: "active", isCustomizable: true }];
              }
              if (table === schema.productVariants) {
                const id = Number(dialect.sqlToQuery(condition).params[0]);
                if (!fixture.stock.has(id)) return [];
                return [{ id, productId: 1, name: id === 10 ? "M" : "L", status: "active",
                  priceModifier: "0.00", stock: fixture.stock.get(id) }];
              }
              throw new Error("Unexpected table");
            },
          }),
        }),
      }),
    }),
  };
});

afterAll(() => {
  if (fixture.previous === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = fixture.previous;
});

const KEY = Buffer.alloc(32, 7).toString("base64");
const env = {
  SQUARE_ENVIRONMENT: "sandbox",
  SQUARE_OAUTH_CLIENT_ID: "sq0idp-test",
  SQUARE_OAUTH_CLIENT_SECRET: "test-secret-value",
  SQUARE_OAUTH_REDIRECT_URI: "https://legz.example.com/owner/switch",
  SQUARE_TOKEN_ENCRYPTION_KEY: KEY,
} as NodeJS.ProcessEnv;

describe("stock overselling guard", () => {
  it("allows checkout for a stock 0 variant as made to order", () => {
    expect(() => assertVariantStock({ productName: "Tee", variantName: "M", stock: 0, quantity: 1 }))
      .not.toThrow();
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
  it("allows undefined stock as untracked", () => {
    expect(() => assertVariantStock({ productName: "Tee", variantName: "M", stock: undefined, quantity: 3 })).not.toThrow();
  });
});

describe("priceItems stock aggregation", () => {
  const line = (variantId: number, quantity: number) => ({ productId: 1, variantId, quantity });
  beforeEach(() => {
    fixture.stock.clear();
    fixture.stock.set(10, 3);
    fixture.stock.set(11, 3);
  });

  it("refuses duplicate lines whose combined quantity exceeds tracked stock", async () => {
    await expect(priceItems([line(10, 2), line(10, 2)])).rejects.toMatchObject({
      code: "BAD_REQUEST",
      message: expect.stringContaining("Only 3 left of Tee (M)"),
    });
  });
  it("allows duplicate lines up to the tracked stock", async () => {
    await expect(priceItems([line(10, 1), line(10, 2)])).resolves.toHaveLength(2);
  });
  it("counts different variants separately", async () => {
    await expect(priceItems([line(10, 3), line(11, 3)])).resolves.toHaveLength(2);
  });
  it.each([0, null, undefined])("allows duplicate lines when stock is %s", async (stock) => {
    fixture.stock.set(10, stock);
    await expect(priceItems([line(10, 2), line(10, 3)])).resolves.toHaveLength(2);
  });
});

describe("Square OAuth callback route alignment", () => {
  it("callback path is the real /owner/switch handler", () => {
    const app = readFileSync(new URL("../client/src/App.tsx", import.meta.url), "utf8");
    expect(app).toContain('path={"/owner/switch"}');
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
  it.each(["?", "?x=1", "#", "#section", "/"])("rejects redirect URI suffix %s at runtime", (suffix) => {
    const configured = { ...env, SQUARE_OAUTH_REDIRECT_URI: "https://legz.example.com/owner/switch" + suffix };
    expect(() => buildSquareAuthorizeUrl({ state: "s".repeat(43), env: configured })).toThrow(/\/owner\/switch/);
  });

  it("validates the callback in production startup", () => {
    const problems = (uri?: string) => validateProductionEnv({
      ...env,
      ...(uri === undefined ? {} : { SQUARE_OAUTH_REDIRECT_URI: uri }),
    }).filter((p) => p.includes("SQUARE_OAUTH_REDIRECT_URI"));
    expect(problems("https://legz.example.com/owner/switch")).toEqual([]);
    for (const uri of [
      "https://legz.example.com/owner/switch?",
      "https://legz.example.com/owner/switch#",
      "https://legz.example.com/owner/switch?x=1",
      "https://legz.example.com/owner/switch#section",
      "https://legz.example.com/admin/square/callback",
      "https://legz.example.com/owner/switch/",
    ]) {
      expect(problems(uri)).toEqual([expect.stringContaining("/owner/switch")]);
    }
    expect(problems("http://legz.example.com/owner/switch")).toEqual([
      "SQUARE_OAUTH_REDIRECT_URI must be a valid https:// URL in production",
    ]);
    expect(problems("")).toEqual([expect.stringContaining("Square connect is partially configured")]);
    expect(validateProductionEnv({}).filter((p) => p.includes("SQUARE_OAUTH_REDIRECT_URI"))).toEqual([]);
  });
});

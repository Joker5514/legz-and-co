import { describe, expect, it, vi } from "vitest";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";
import { validateSquareConfig } from "./pricing";
import {
  buildSquareAuthorizeUrl,
  buildSwitchReadiness,
  decryptSquareToken,
  encryptSquareToken,
  exchangeSquareOAuthCode,
  fetchSquareCatalog,
  fetchSquareLocations,
  hashOAuthState,
  localProductHash,
  mapSquareCatalog,
  oauthStateMatches,
  parseVariantName,
  planSquareImportApply,
  previewSquareImport,
  type LocalProduct,
} from "./squareConnect";

const KEY = Buffer.alloc(32, 7).toString("base64");
const env = {
  SQUARE_ENVIRONMENT: "sandbox",
  SQUARE_OAUTH_CLIENT_ID: "sq0idp-test",
  SQUARE_OAUTH_CLIENT_SECRET: "test-secret-value",
  SQUARE_OAUTH_REDIRECT_URI: "https://legz.example.com/owner/switch",
  SQUARE_TOKEN_ENCRYPTION_KEY: KEY,
} as NodeJS.ProcessEnv;

const catalogObjects = [
  { type: "IMAGE", id: "img1", image_data: { url: "https://img.example.com/crew.jpg" } },
  { type: "CATEGORY", id: "cat1", category_data: { name: "Sweatshirts" } },
  {
    type: "ITEM", id: "item1",
    item_data: {
      name: "Faith Hope Love Crewneck", description: "Cream crewneck", category_id: "cat1",
      image_ids: ["img1"],
      variations: [
        { id: "var-m", item_variation_data: { name: "Cream, M", sku: "FHL-CREAM-M", price_money: { amount: 1800, currency: "USD" } } },
        { id: "var-l", item_variation_data: { name: "Cream, L", sku: "FHL-CREAM-L", price_money: { amount: 2000, currency: "USD" } } },
      ],
    },
  },
  {
    type: "ITEM", id: "item-variable",
    item_data: { name: "Variable price", variations: [{ id: "var-x", item_variation_data: { name: "Regular" } }] },
  },
];

function localFromDraft(overrides: Partial<LocalProduct> = {}): LocalProduct {
  const [draft] = mapSquareCatalog(catalogObjects);
  const local: LocalProduct = {
    id: 10, name: draft.name, description: draft.description, category: draft.category,
    basePriceCents: draft.basePriceCents, sku: draft.sku, imageUrl: draft.imageUrl,
    status: "active", squareItemId: draft.squareItemId, squareImportHash: draft.importHash,
    variants: draft.variants.map((v, i) => ({
      id: 100 + i, productId: 10, name: v.name, color: v.color, size: v.size, sku: v.sku,
      priceModifierCents: v.priceModifierCents, squareVariationId: v.squareVariationId, squareImportHash: null,
    })),
    ...overrides,
  };
  return local;
}

describe("Square OAuth connect", () => {
  it("builds a sandbox authorize URL with scopes, redirect, and CSRF state", () => {
    const state = "s".repeat(43);
    const url = new URL(buildSquareAuthorizeUrl({ state, env }));
    expect(url.origin).toBe("https://connect.squareupsandbox.com");
    expect(url.pathname).toBe("/oauth2/authorize");
    expect(url.searchParams.get("client_id")).toBe("sq0idp-test");
    expect(url.searchParams.get("scope")).toContain("ITEMS_READ");
    expect(url.searchParams.get("state")).toBe(state);
    expect(url.searchParams.get("redirect_uri")).toBe(env.SQUARE_OAUTH_REDIRECT_URI);
    expect(url.toString()).not.toContain("test-secret-value");
    expect(oauthStateMatches(state, hashOAuthState(state))).toBe(true);
    expect(oauthStateMatches("x".repeat(43), hashOAuthState(state))).toBe(false);
  });

  it("rejects a Square redirect URI that is not exactly /owner/switch", () => {
    for (const bad of [
      "https://legz.example.com/owner",
      "https://legz.example.com/owner/switch/",
      "https://legz.example.com/owner/switch?next=/",
      "https://legz.example.com/owner/switch#done",
      "https://legz.example.com/api/square/callback",
    ]) {
      expect(
        () => buildSquareAuthorizeUrl({ state: "s".repeat(43), env: { ...env, SQUARE_OAUTH_REDIRECT_URI: bad } }),
        bad,
      ).toThrow(/exactly \/owner\/switch/);
    }
  });

  it("fails closed without a strong token encryption key", () => {
    expect(() => encryptSquareToken("token", { ...env, SQUARE_TOKEN_ENCRYPTION_KEY: "short" }))
      .toThrow(/refusing to store Square tokens/);
    expect(() => buildSquareAuthorizeUrl({ state: "s".repeat(43), env: { ...env, SQUARE_TOKEN_ENCRYPTION_KEY: "" } }))
      .toThrow(/SQUARE_TOKEN_ENCRYPTION_KEY/);
  });

  it("encrypts tokens with authenticated encryption and no plaintext", () => {
    const stored = encryptSquareToken("square-access-token-value", env);
    expect(stored).not.toContain("square-access-token-value");
    expect(stored.startsWith("v1.")).toBe(true);
    expect(decryptSquareToken(stored, env)).toBe("square-access-token-value");
    // Flip a mid-ciphertext character: trailing base64 chars can carry
    // padding bits, so tampering there may decode to identical bytes.
    const mid = Math.floor(stored.length / 2);
    const tampered = stored.slice(0, mid) + (stored[mid] === "A" ? "B" : "A") + stored.slice(mid + 1);
    expect(() => decryptSquareToken(tampered, env)).toThrow();
  });

  it("exchanges a code with injectable fetch and never leaks the secret on failure", async () => {
    const okFetch = vi.fn(async () => ({
      ok: true, status: 200,
      json: async () => ({
        access_token: "access-value", refresh_token: "refresh-value", merchant_id: "merchant1",
        expires_at: "2027-01-01T00:00:00Z", scopes: ["ITEMS_READ"],
      }),
    })) as unknown as typeof fetch;
    const tokens = await exchangeSquareOAuthCode({ code: "code1", env, fetchFn: okFetch });
    expect(tokens.merchantId).toBe("merchant1");
    const [, init] = (okFetch as any).mock.calls[0];
    expect(JSON.parse(init.body)).toMatchObject({ grant_type: "authorization_code", code: "code1" });

    const badFetch = (async () => ({
      ok: false, status: 400,
      json: async () => ({ errors: [{ code: "BAD_REQUEST", detail: "test-secret-value" }] }),
    })) as unknown as typeof fetch;
    await expect(exchangeSquareOAuthCode({ code: "bad", env, fetchFn: badFetch }))
      .rejects.toThrow(/Square sign-in failed \(400\): BAD_REQUEST/);
    await expect(exchangeSquareOAuthCode({ code: "bad", env, fetchFn: badFetch }))
      .rejects.not.toThrow(/test-secret-value/);
  });

  it("OAuth-only config does not break demo payment validation", () => {
    expect(validateSquareConfig({ PAYMENT_MODE: "demo", ...env })).toEqual([]);
    expect(validateSquareConfig({ PAYMENT_MODE: "demo", SQUARE_ACCESS_TOKEN: "partial" }).length).toBeGreaterThan(0);
  });
});

describe("Square catalog import mapping and preview", () => {
  it("maps items, images, categories, sizes, colors, SKUs, and price modifiers", () => {
    const drafts = mapSquareCatalog(catalogObjects);
    expect(drafts).toHaveLength(1); // variable-price item skipped, not guessed
    expect(drafts[0]).toMatchObject({
      squareItemId: "item1", name: "Faith Hope Love Crewneck", category: "Sweatshirts",
      basePriceCents: 1800, imageUrl: "https://img.example.com/crew.jpg",
    });
    expect(drafts[0].variants).toEqual(expect.arrayContaining([
      expect.objectContaining({ squareVariationId: "var-m", color: "Cream", size: "M", sku: "FHL-CREAM-M", priceModifierCents: 0 }),
      expect.objectContaining({ squareVariationId: "var-l", color: "Cream", size: "L", sku: "FHL-CREAM-L", priceModifierCents: 200 }),
    ]));
    expect(parseVariantName("Black / XL")).toEqual({ color: "Black", size: "XL" });
  });

  it("fetches locations and paginated catalog with the OAuth token", async () => {
    const calls: string[] = [];
    const fetchFn = (async (url: string) => {
      calls.push(String(url));
      if (String(url).includes("/v2/locations")) {
        return { ok: true, status: 200, json: async () => ({ locations: [{ id: "loc1", name: "Mobile", status: "ACTIVE", currency: "USD" }] }) };
      }
      if (!String(url).includes("cursor=")) {
        return { ok: true, status: 200, json: async () => ({ objects: [catalogObjects[2]], cursor: "next" }) };
      }
      return { ok: true, status: 200, json: async () => ({ objects: [catalogObjects[0], catalogObjects[1]] }) };
    }) as unknown as typeof fetch;
    await expect(fetchSquareLocations({ accessToken: "t", env, fetchFn }))
      .resolves.toEqual([{ id: "loc1", name: "Mobile", status: "ACTIVE", currency: "USD" }]);
    const objects = await fetchSquareCatalog({ accessToken: "t", env, fetchFn });
    expect(objects).toHaveLength(3);
    expect(calls.some((u) => u.includes("types=ITEM%2CIMAGE%2CCATEGORY"))).toBe(true);
  });

  it("previews create, unchanged, update, and local-edit conflict without mutating", () => {
    const drafts = mapSquareCatalog(catalogObjects);
    expect(previewSquareImport(drafts, [])[0].action).toBe("create");

    const unchanged = localFromDraft();
    expect(localProductHash(unchanged)).toBe(drafts[0].importHash);
    expect(previewSquareImport(drafts, [unchanged])[0].action).toBe("unchanged");

    // Square changed, local still equals last import -> update.
    const changedDrafts = mapSquareCatalog(JSON.parse(JSON.stringify(catalogObjects).replace('"amount":1800', '"amount":1900')));
    expect(previewSquareImport(changedDrafts, [unchanged])[0]).toMatchObject({ action: "update" });

    // Local edited after import + Square changed -> conflict, preserved by default.
    const locallyEdited = localFromDraft({ name: "Heather renamed this" });
    const conflict = previewSquareImport(changedDrafts, [locallyEdited])[0];
    expect(conflict.action).toBe("conflict");
    expect(planSquareImportApply([conflict], ["item1"])[0].outcome).toBe("conflict");
    expect(planSquareImportApply([conflict], ["item1"], ["item1"])[0].outcome).toBe("update");

    // Same name but unlinked -> conflict, never silently merged.
    const unlinked = localFromDraft({ squareItemId: null, squareImportHash: null });
    expect(previewSquareImport(drafts, [unlinked])[0].action).toBe("conflict");
  });

  it("deleted-in-Square products become approval-gated archive candidates", () => {
    const drafts = mapSquareCatalog(catalogObjects);
    const deleted = localFromDraft({
      id: 11, name: "Gone Crewneck", squareItemId: "item-deleted", squareImportHash: "h",
    });
    const alreadyArchived = localFromDraft({
      id: 12, name: "Old Crewneck", squareItemId: "item-old", status: "archived",
    });
    const preview = previewSquareImport(drafts, [localFromDraft(), deleted, alreadyArchived]);
    const archive = preview.find((i) => i.action === "archive");
    expect(archive).toMatchObject({ localProductId: 11, draft: { squareItemId: "item-deleted" } });
    expect(preview.some((i) => i.localProductId === 12)).toBe(false);
    // Never archives without explicit approval of that item.
    expect(planSquareImportApply(preview, ["item1"]).find((d) => d.item.action === "archive")?.outcome)
      .toBe("skipped");
    expect(planSquareImportApply(preview, ["item1", "item-deleted"])
      .find((d) => d.item.action === "archive")?.outcome).toBe("archive");
  });

  it("apply planning is approval-gated and idempotent after import", () => {
    const drafts = mapSquareCatalog(catalogObjects);
    const create = previewSquareImport(drafts, []);
    expect(planSquareImportApply(create, [])[0].outcome).toBe("skipped");
    expect(planSquareImportApply(create, ["item1"])[0].outcome).toBe("create");
    const afterImport = previewSquareImport(drafts, [localFromDraft()]);
    expect(planSquareImportApply(afterImport, ["item1"])[0].outcome).toBe("unchanged");
  });
});

describe("switch readiness and authorization", () => {
  it("keeps test order/refund explicitly unverified and lists blockers", () => {
    const readiness = buildSwitchReadiness({
      configured: true, connected: true, locationId: "loc1", importedProductCount: 28,
      lastImportAt: null, ownerNotifyEmail: "owner@example.com", businessHoursSet: true,
      storeRulesConfirmed: true,
    });
    expect(readiness.readyToPublish).toBe(false);
    expect(readiness.blockers).toEqual(expect.arrayContaining([
      expect.stringMatching(/Test order: Not verified/),
      expect.stringMatching(/Test refund: Not verified/),
    ]));
  });

  function caller(role: "user" | "management_admin" | "super_admin") {
    const ctx: TrpcContext = {
      user: {
        id: 1, openId: "square-connect-test", email: "owner@example.com", name: "Owner",
        loginMethod: "manus", role, createdAt: new Date(), updatedAt: new Date(), lastSignedIn: new Date(),
      },
      req: { protocol: "https", headers: {} } as TrpcContext["req"],
      res: { clearCookie: () => undefined } as unknown as TrpcContext["res"],
    };
    return appRouter.createCaller(ctx);
  }

  it("rejects non-admin users from every Square switch procedure", async () => {
    const api = caller("user");
    await expect(api.squareConnect.status()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.squareConnect.authorizeUrl()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.squareConnect.importPreview()).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.squareConnect.importApply({ confirm: true, approvedSquareItemIds: ["item1"] }))
      .rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.squareConnect.disconnect({ confirm: true })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(api.squareConnect.readiness()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("admin status reports unconfigured honestly without token fields", async () => {
    const saved = { ...process.env };
    for (const name of ["SQUARE_OAUTH_CLIENT_ID", "SQUARE_OAUTH_CLIENT_SECRET", "SQUARE_OAUTH_REDIRECT_URI", "SQUARE_TOKEN_ENCRYPTION_KEY", "DATABASE_URL"]) {
      delete process.env[name];
    }
    try {
      const status: any = await caller("management_admin").squareConnect.status();
      expect(status.configured).toBe(false);
      expect(status.connected).toBe(false);
      expect(status.missingEnv).toContain("SQUARE_OAUTH_CLIENT_ID");
      expect(status).not.toHaveProperty("accessToken");
      expect(status).not.toHaveProperty("encryptedAccessToken");
    } finally {
      process.env = saved;
    }
  });
});

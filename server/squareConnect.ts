/**
 * Square OAuth connect + catalog import for Heather's switch (Lane D).
 *
 * Heather signs in to Square herself (OAuth) — she never pastes API keys.
 * Tokens are stored only as AES-256-GCM ciphertext and are never returned
 * by any API or logged. Catalog preview is read-only; apply re-fetches from
 * Square server-side and only writes explicitly approved items.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "crypto";
import { and, desc, eq, gt, isNull, ne } from "drizzle-orm";
import {
  auditLogs, productVariants, products, squareConnections, squareImportRuns, squareOAuthStates,
} from "../drizzle/schema";
import { getDb } from "./db";
import { squareBaseUrl, SQUARE_VERSION } from "./square";
import { setMoneyGatePause, squareIdentityProblems } from "./moneyGates";
import { deactivateOutstandingPaymentLinks } from "./payments";

export const SQUARE_OAUTH_SCOPES = ["MERCHANT_PROFILE_READ", "ITEMS_READ"] as const;
/**
 * The one real Square OAuth callback handler: the Owner Switch page reads
 * ?code&state and completes the connect (client/src/pages/admin/
 * OwnerSimple.tsx, route /owner/switch in App.tsx). The redirect URI
 * registered with Square must land exactly here — a dead callback path
 * (the old /admin/square/callback docs) strands Heather after sign-in.
 */
export const SQUARE_OAUTH_CALLBACK_PATH = "/owner/switch";
export const SQUARE_OAUTH_ENV = [
  "SQUARE_OAUTH_CLIENT_ID",
  "SQUARE_OAUTH_CLIENT_SECRET",
  "SQUARE_OAUTH_REDIRECT_URI",
  "SQUARE_TOKEN_ENCRYPTION_KEY",
] as const;

export function squareOAuthMissingEnv(env: NodeJS.ProcessEnv = process.env): string[] {
  return SQUARE_OAUTH_ENV.filter((name) => !env[name]?.trim());
}

function requireOAuthConfig(env: NodeJS.ProcessEnv) {
  const missing = squareOAuthMissingEnv(env);
  if (missing.length) {
    throw new Error("Square connect is not configured yet; missing " + missing.join(", "));
  }
  const redirect = new URL(env.SQUARE_OAUTH_REDIRECT_URI!.trim());
  if (redirect.protocol !== "https:" && redirect.hostname !== "localhost") {
    throw new Error("SQUARE_OAUTH_REDIRECT_URI must be an https URL (localhost allowed for development)");
  }
  if (redirect.pathname !== SQUARE_OAUTH_CALLBACK_PATH || /[?#]/.test(env.SQUARE_OAUTH_REDIRECT_URI!)) {
    throw new Error(
      `SQUARE_OAUTH_REDIRECT_URI must be exactly https://<your-domain>${SQUARE_OAUTH_CALLBACK_PATH} ` +
      "(the Owner Switch page completes the Square connect; any other path is a dead callback)",
    );
  }
  return {
    clientId: env.SQUARE_OAUTH_CLIENT_ID!.trim(),
    clientSecret: env.SQUARE_OAUTH_CLIENT_SECRET!.trim(),
    redirectUri: redirect.toString(),
  };
}

/** 32-byte key as base64 or 64-char hex. Anything else fails closed. */
export function parseTokenEncryptionKey(raw: string | undefined): Buffer {
  const value = (raw ?? "").trim();
  let key: Buffer | null = null;
  if (/^[0-9a-fA-F]{64}$/.test(value)) key = Buffer.from(value, "hex");
  else if (value) {
    try { key = Buffer.from(value, "base64"); } catch { key = null; }
  }
  if (!key || key.length !== 32) {
    throw new Error("SQUARE_TOKEN_ENCRYPTION_KEY must be a 32-byte key (base64 or 64-char hex); refusing to store Square tokens");
  }
  return key;
}

export function encryptSquareToken(plaintext: string, env: NodeJS.ProcessEnv = process.env): string {
  if (!plaintext) throw new Error("Refusing to encrypt an empty Square token");
  const key = parseTokenEncryptionKey(env.SQUARE_TOKEN_ENCRYPTION_KEY);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export function decryptSquareToken(stored: string, env: NodeJS.ProcessEnv = process.env): string {
  const key = parseTokenEncryptionKey(env.SQUARE_TOKEN_ENCRYPTION_KEY);
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") throw new Error("Stored Square token format is not recognized; reconnect Square");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(parts[1], "base64url"));
  decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]).toString("utf8");
}

export function newOAuthState(): string {
  return randomBytes(32).toString("base64url");
}
export function hashOAuthState(state: string): string {
  return createHash("sha256").update(state).digest("hex");
}
export function oauthStateMatches(state: string, storedHash: string): boolean {
  const a = Buffer.from(hashOAuthState(state));
  const b = Buffer.from(storedHash);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function buildSquareAuthorizeUrl(opts: {
  state: string;
  env?: NodeJS.ProcessEnv;
}): string {
  const env = opts.env ?? process.env;
  const cfg = requireOAuthConfig(env);
  parseTokenEncryptionKey(env.SQUARE_TOKEN_ENCRYPTION_KEY); // fail before Heather signs in
  if (!opts.state || opts.state.length < 32) throw new Error("OAuth state is too short");
  const url = new URL("/oauth2/authorize", squareBaseUrl(env));
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("scope", SQUARE_OAUTH_SCOPES.join(" "));
  url.searchParams.set("session", "false");
  url.searchParams.set("state", opts.state);
  url.searchParams.set("redirect_uri", cfg.redirectUri);
  return url.toString();
}

async function squareJson(fetchFn: typeof fetch, url: string, init: RequestInit, label: string): Promise<any> {
  let res: Response;
  try { res = await fetchFn(url, init); }
  catch { throw new Error(label + " could not reach Square; try again"); }
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const codes = Array.isArray(data?.errors)
      ? data.errors.map((e: any) => String(e?.code ?? "")).filter(Boolean).join(", ")
      : "";
    throw new Error(label + " failed (" + res.status + ")" + (codes ? ": " + codes : ""));
  }
  return data;
}

export interface SquareTokenSet {
  accessToken: string;
  refreshToken: string | null;
  merchantId: string;
  expiresAt: Date | null;
  scopes: string[];
}

export async function exchangeSquareOAuthCode(opts: {
  code: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<SquareTokenSet> {
  const env = opts.env ?? process.env;
  const cfg = requireOAuthConfig(env);
  parseTokenEncryptionKey(env.SQUARE_TOKEN_ENCRYPTION_KEY);
  if (!opts.code?.trim()) throw new Error("Square sign-in code is missing");
  const data = await squareJson(opts.fetchFn ?? fetch, squareBaseUrl(env) + "/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Square-Version": SQUARE_VERSION },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      code: opts.code.trim(),
      grant_type: "authorization_code",
      redirect_uri: cfg.redirectUri,
    }),
  }, "Square sign-in");
  if (!data.access_token || !data.merchant_id) throw new Error("Square sign-in did not return a usable connection");
  return {
    accessToken: String(data.access_token),
    refreshToken: data.refresh_token ? String(data.refresh_token) : null,
    merchantId: String(data.merchant_id),
    expiresAt: data.expires_at ? new Date(data.expires_at) : null,
    scopes: Array.isArray(data.scopes) ? data.scopes.map(String) : [...SQUARE_OAUTH_SCOPES],
  };
}

export async function refreshSquareOAuthToken(opts: {
  refreshToken: string;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}): Promise<SquareTokenSet> {
  const env = opts.env ?? process.env;
  const cfg = requireOAuthConfig(env);
  const data = await squareJson(opts.fetchFn ?? fetch, squareBaseUrl(env) + "/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Square-Version": SQUARE_VERSION },
    body: JSON.stringify({
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: opts.refreshToken,
      grant_type: "refresh_token",
    }),
  }, "Square connection refresh");
  if (!data.access_token || !data.merchant_id) throw new Error("Square connection refresh did not return a usable connection");
  return {
    accessToken: String(data.access_token),
    refreshToken: data.refresh_token ? String(data.refresh_token) : opts.refreshToken,
    merchantId: String(data.merchant_id),
    expiresAt: data.expires_at ? new Date(data.expires_at) : null,
    scopes: Array.isArray(data.scopes) ? data.scopes.map(String) : [...SQUARE_OAUTH_SCOPES],
  };
}

function bearerHeaders(accessToken: string) {
  return { Authorization: "Bearer " + accessToken, "Content-Type": "application/json", "Square-Version": SQUARE_VERSION };
}

export interface SquareLocation { id: string; name: string; status: string | null; currency: string | null }

export async function fetchSquareLocations(opts: {
  accessToken: string; env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch;
}): Promise<SquareLocation[]> {
  const env = opts.env ?? process.env;
  const data = await squareJson(opts.fetchFn ?? fetch, squareBaseUrl(env) + "/v2/locations", {
    method: "GET", headers: bearerHeaders(opts.accessToken),
  }, "Square locations");
  return (Array.isArray(data.locations) ? data.locations : [])
    .filter((l: any) => l?.id)
    .map((l: any) => ({
      id: String(l.id),
      name: String(l.name ?? "Square location"),
      status: l.status ? String(l.status) : null,
      currency: l.currency ? String(l.currency) : null,
    }));
}

export async function fetchSquareCatalog(opts: {
  accessToken: string; env?: NodeJS.ProcessEnv; fetchFn?: typeof fetch;
}): Promise<any[]> {
  const env = opts.env ?? process.env;
  const fetchFn = opts.fetchFn ?? fetch;
  const objects: any[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 50; page++) {
    const url = new URL("/v2/catalog/list", squareBaseUrl(env));
    url.searchParams.set("types", "ITEM,IMAGE,CATEGORY");
    if (cursor) url.searchParams.set("cursor", cursor);
    const data = await squareJson(fetchFn, url.toString(), {
      method: "GET", headers: bearerHeaders(opts.accessToken),
    }, "Square catalog import");
    if (Array.isArray(data.objects)) objects.push(...data.objects);
    if (Array.isArray(data.related_objects)) objects.push(...data.related_objects);
    cursor = data.cursor ? String(data.cursor) : undefined;
    if (!cursor) break;
    if (page === 49) throw new Error("Square catalog is too large to import safely in one run");
  }
  return objects;
}

// ---------------------------------------------------------------------------
// Catalog mapping + diff (pure; preview never mutates)
// ---------------------------------------------------------------------------

export interface SquareVariantDraft {
  squareVariationId: string;
  name: string;
  color: string | null;
  size: string | null;
  sku: string | null;
  priceCents: number;
  priceModifierCents: number;
}
export interface SquareProductDraft {
  squareItemId: string;
  name: string;
  description: string | null;
  category: string | null;
  basePriceCents: number;
  sku: string | null;
  imageUrl: string | null;
  variants: SquareVariantDraft[];
  importHash: string;
}
export interface LocalVariant {
  id: number; productId: number; name: string; color: string | null; size: string | null;
  sku: string | null; priceModifierCents: number; squareVariationId: string | null; squareImportHash: string | null;
}
export interface LocalProduct {
  id: number; name: string; description: string | null; category: string | null;
  basePriceCents: number; sku: string | null; imageUrl: string | null; status: string | null;
  squareItemId: string | null; squareImportHash: string | null; variants: LocalVariant[];
}

const SIZES = new Set(["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "XXL", "XXXL", "SMALL", "MEDIUM", "LARGE"]);
export function parseVariantName(name: string): { color: string | null; size: string | null } {
  const parts = name.split(/[,/|]/).map((p) => p.trim()).filter(Boolean);
  let size: string | null = null;
  const rest: string[] = [];
  for (const part of parts.length ? parts : [name.trim()]) {
    if (!size && SIZES.has(part.toUpperCase())) size = part.toUpperCase();
    else rest.push(part);
  }
  return { size, color: rest.join(" / ") || null };
}

function canonicalHash(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}
export function productDraftHash(d: Omit<SquareProductDraft, "importHash">): string {
  return canonicalHash({
    name: d.name, description: d.description, category: d.category,
    basePriceCents: d.basePriceCents, sku: d.sku, imageUrl: d.imageUrl,
    variants: d.variants.map((v) => [v.squareVariationId, v.name, v.color, v.size, v.sku, v.priceModifierCents]),
  });
}
export function localProductHash(p: LocalProduct): string {
  return canonicalHash({
    name: p.name, description: p.description, category: p.category,
    basePriceCents: p.basePriceCents, sku: p.sku, imageUrl: p.imageUrl,
    variants: p.variants
      .filter((v) => v.squareVariationId)
      .sort((a, b) => String(a.squareVariationId).localeCompare(String(b.squareVariationId)))
      .map((v) => [v.squareVariationId, v.name, v.color, v.size, v.sku, v.priceModifierCents]),
  });
}

export function mapSquareCatalog(objects: any[]): SquareProductDraft[] {
  const images = new Map<string, string>();
  const categories = new Map<string, string>();
  for (const o of objects) {
    if (o?.type === "IMAGE" && o.id && o.image_data?.url) images.set(String(o.id), String(o.image_data.url));
    if (o?.type === "CATEGORY" && o.id && o.category_data?.name) categories.set(String(o.id), String(o.category_data.name));
  }
  const drafts: SquareProductDraft[] = [];
  for (const o of objects) {
    if (o?.type !== "ITEM" || !o.id || o.is_deleted) continue;
    const item = o.item_data ?? {};
    const rawVariations = Array.isArray(item.variations) ? item.variations : [];
    const priced = rawVariations
      .filter((v: any) => v?.id && !v.is_deleted)
      .map((v: any) => {
        const vd = v.item_variation_data ?? {};
        const amount = vd.price_money?.amount;
        return {
          id: String(v.id),
          name: String(vd.name ?? "Regular").slice(0, 100),
          sku: vd.sku ? String(vd.sku).slice(0, 100) : null,
          priceCents: Number.isInteger(amount) && amount > 0 && (vd.price_money?.currency ?? "USD") === "USD" ? amount : null,
        };
      })
      .filter((v: any) => v.priceCents !== null);
    if (!priced.length) continue; // variable-price items cannot be imported safely yet
    const basePriceCents = Math.min(...priced.map((v: any) => v.priceCents));
    const variants: SquareVariantDraft[] = priced.map((v: any) => {
      const parsed = parseVariantName(v.name);
      return {
        squareVariationId: v.id, name: v.name, color: parsed.color, size: parsed.size,
        sku: v.sku, priceCents: v.priceCents, priceModifierCents: v.priceCents - basePriceCents,
      };
    }).sort((a: SquareVariantDraft, b: SquareVariantDraft) => a.squareVariationId.localeCompare(b.squareVariationId));
    const imageId = Array.isArray(item.image_ids) ? item.image_ids.find((id: any) => images.has(String(id))) : null;
    const draft: Omit<SquareProductDraft, "importHash"> = {
      squareItemId: String(o.id),
      name: String(item.name ?? "Untitled Square item").slice(0, 255),
      description: item.description ? String(item.description) : null,
      category: item.category_id ? (categories.get(String(item.category_id)) ?? null) : null,
      basePriceCents,
      sku: variants.length === 1 ? variants[0].sku : null,
      imageUrl: imageId ? images.get(String(imageId))! : null,
      variants,
    };
    drafts.push({ ...draft, importHash: productDraftHash(draft) });
  }
  return drafts.sort((a, b) => a.name.localeCompare(b.name));
}

export type ImportAction = "create" | "update" | "unchanged" | "conflict" | "archive";
export interface ImportPreviewItem {
  action: ImportAction;
  reason: string;
  localProductId: number | null;
  draft: SquareProductDraft;
  changes: string[];
}

function changedFields(local: LocalProduct, draft: SquareProductDraft): string[] {
  const changes: string[] = [];
  if (local.name !== draft.name) changes.push("name");
  if ((local.description ?? null) !== draft.description) changes.push("description");
  if ((local.category ?? null) !== draft.category) changes.push("category");
  if (local.basePriceCents !== draft.basePriceCents) changes.push("price");
  if ((local.sku ?? null) !== draft.sku) changes.push("sku");
  if ((local.imageUrl ?? null) !== draft.imageUrl) changes.push("photo");
  const localVars = new Map(local.variants.filter((v) => v.squareVariationId).map((v) => [v.squareVariationId!, v]));
  if (localVars.size !== draft.variants.length) changes.push("options");
  else if (draft.variants.some((v) => {
    const l = localVars.get(v.squareVariationId);
    return !l || l.name !== v.name || l.color !== v.color || l.size !== v.size || l.sku !== v.sku || l.priceModifierCents !== v.priceModifierCents;
  })) changes.push("options");
  return changes;
}

export function previewSquareImport(drafts: SquareProductDraft[], local: LocalProduct[]): ImportPreviewItem[] {
  const bySquareId = new Map(local.filter((p) => p.squareItemId).map((p) => [p.squareItemId!, p]));
  const bySku = new Map(local.filter((p) => p.sku).map((p) => [p.sku!.toLowerCase(), p]));
  const byName = new Map(local.map((p) => [p.name.trim().toLowerCase(), p]));
  const items: ImportPreviewItem[] = drafts.map((draft): ImportPreviewItem => {
    const linked = bySquareId.get(draft.squareItemId);
    if (linked) {
      const changes = changedFields(linked, draft);
      if (!changes.length) return { action: "unchanged", reason: "Already matches Square", localProductId: linked.id, draft, changes };
      const localEdited = !linked.squareImportHash || localProductHash(linked) !== linked.squareImportHash;
      if (localEdited) {
        return { action: "conflict", reason: "This product was edited here after the last Square import; importing would overwrite those edits", localProductId: linked.id, draft, changes };
      }
      return { action: "update", reason: "Square changed since the last import", localProductId: linked.id, draft, changes };
    }
    const possible = (draft.sku ? bySku.get(draft.sku.toLowerCase()) : undefined) ?? byName.get(draft.name.trim().toLowerCase());
    if (possible) {
      return { action: "conflict", reason: "A similar product already exists here but is not linked to Square; approve force only if it is the same product", localProductId: possible.id, draft, changes: changedFields(possible, draft) };
    }
    return { action: "create", reason: "New product from Square", localProductId: null, draft, changes: ["new product"] };
  });
  // Audit High 4: a Square-linked product missing from Square (deleted, or
  // no longer priced) must not stay purchasable forever. It becomes an
  // explicit archive candidate; nothing archives without owner approval.
  const draftIds = new Set(drafts.map((d) => d.squareItemId));
  for (const p of local) {
    if (!p.squareItemId || draftIds.has(p.squareItemId) || p.status === "archived") continue;
    const draft: SquareProductDraft = {
      squareItemId: p.squareItemId, name: p.name, description: p.description,
      category: p.category, basePriceCents: p.basePriceCents, sku: p.sku,
      imageUrl: p.imageUrl,
      variants: p.variants.filter((v) => v.squareVariationId).map((v) => ({
        squareVariationId: v.squareVariationId!, name: v.name, color: v.color,
        size: v.size, sku: v.sku, priceCents: p.basePriceCents + v.priceModifierCents,
        priceModifierCents: v.priceModifierCents,
      })),
      importHash: p.squareImportHash ?? "",
    };
    items.push({
      action: "archive",
      reason: "No longer in Square (deleted there); archive it here so it cannot be bought",
      localProductId: p.id, draft, changes: ["deleted in Square"],
    });
  }
  return items;
}

export type ImportApplyOutcome = "create" | "update" | "unchanged" | "skipped" | "conflict" | "archive";
export function planSquareImportApply(
  items: ImportPreviewItem[],
  approvedSquareItemIds: string[],
  forceSquareItemIds: string[] = [],
): Array<{ item: ImportPreviewItem; outcome: ImportApplyOutcome; reason: string }> {
  const approved = new Set(approvedSquareItemIds);
  const force = new Set(forceSquareItemIds);
  return items.map((item) => {
    if (!approved.has(item.draft.squareItemId)) return { item, outcome: "skipped", reason: "Not approved" };
    if (item.action === "unchanged") return { item, outcome: "unchanged", reason: item.reason };
    if (item.action === "archive") return { item, outcome: "archive", reason: item.reason };
    if (item.action === "conflict" && !force.has(item.draft.squareItemId)) {
      return { item, outcome: "conflict", reason: item.reason };
    }
    return { item, outcome: item.localProductId ? "update" : "create", reason: item.reason };
  });
}

// ---------------------------------------------------------------------------
// Readiness (plain English; unverified stays unverified)
// ---------------------------------------------------------------------------

export interface SwitchReadinessInput {
  configured: boolean;
  connected: boolean;
  locationId: string | null;
  importedProductCount: number;
  lastImportAt: Date | string | null;
  ownerNotifyEmail: string;
  businessHoursSet: boolean;
  storeRulesConfirmed: boolean;
}
export function buildSwitchReadiness(input: SwitchReadinessInput) {
  const steps = [
    { id: "square_connected", label: "Connect Square", done: input.connected,
      detail: input.connected ? "Square is connected" : input.configured ? "Tap Connect Square and sign in" : "Randy still needs to finish the Square app setup" },
    { id: "location_chosen", label: "Choose your Square location", done: !!input.locationId,
      detail: input.locationId ? "Location chosen" : "Pick the location that receives payouts" },
    { id: "catalog_imported", label: "Import products", done: input.importedProductCount > 0,
      detail: input.importedProductCount > 0 ? input.importedProductCount + " product(s) imported" : "No Square products imported yet" },
    { id: "store_rules", label: "Confirm pickup, delivery, shipping, and turnaround", done: input.storeRulesConfirmed,
      detail: input.storeRulesConfirmed ? "Store rules confirmed" : "Store rules are not confirmed yet" },
    { id: "alerts", label: "Order alerts", done: !!input.ownerNotifyEmail.trim(),
      detail: input.ownerNotifyEmail.trim() ? "Order alert email is set" : "Add an email for new-order alerts" },
    { id: "hours", label: "Business hours", done: input.businessHoursSet,
      detail: input.businessHoursSet ? "Business hours are set" : "Business hours are not set" },
    { id: "test_order", label: "Test order", done: false, detail: "Not verified yet — place a real test order before publishing" },
    { id: "test_refund", label: "Test refund", done: false, detail: "Not verified yet — refund the test order before publishing" },
  ];
  const blockers = steps.filter((s) => !s.done).map((s) => s.label + ": " + s.detail);
  return { readyToPublish: blockers.length === 0, steps, blockers, lastImportAt: input.lastImportAt };
}

// ---------------------------------------------------------------------------
// DB-backed connection / import store
// ---------------------------------------------------------------------------

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}
const centsToDecimal = (cents: number) => (cents / 100).toFixed(2);
const decimalToCents = (value: string | number | null | undefined) => Math.round(Number(value ?? 0) * 100);

export async function createSquareOAuthState(userId: number, env: NodeJS.ProcessEnv = process.env) {
  requireOAuthConfig(env);
  parseTokenEncryptionKey(env.SQUARE_TOKEN_ENCRYPTION_KEY);
  const db = await requireDb();
  const state = newOAuthState();
  await db.insert(squareOAuthStates).values({
    stateHash: hashOAuthState(state), userId, expiresAt: new Date(Date.now() + 10 * 60 * 1000),
  });
  return state;
}

export async function consumeSquareOAuthState(state: string, userId: number): Promise<boolean> {
  if (!state) return false;
  const db = await requireDb();
  const res: any = await db.update(squareOAuthStates).set({ usedAt: new Date() })
    .where(and(
      eq(squareOAuthStates.stateHash, hashOAuthState(state)),
      eq(squareOAuthStates.userId, userId),
      isNull(squareOAuthStates.usedAt),
      gt(squareOAuthStates.expiresAt, new Date()),
    ));
  return Number(res?.[0]?.affectedRows ?? res?.affectedRows ?? 0) === 1;
}

export async function saveSquareConnection(tokens: SquareTokenSet, userId: number, env: NodeJS.ProcessEnv = process.env) {
  const db = await requireDb();
  const values = {
    merchantId: tokens.merchantId,
    encryptedAccessToken: encryptSquareToken(tokens.accessToken, env),
    encryptedRefreshToken: tokens.refreshToken ? encryptSquareToken(tokens.refreshToken, env) : null,
    tokenExpiresAt: tokens.expiresAt,
    scopes: tokens.scopes.join(" "),
    status: "connected",
    connectedByUserId: userId,
    connectedAt: new Date(),
    disconnectedAt: null,
    updatedAt: new Date(),
  };
  await db.transaction(async (tx: any) => {
    // One active store connection: a new merchant replaces the old one and
    // its stored tokens are wiped, never left usable.
    await tx.update(squareConnections)
      .set({ status: "disconnected", encryptedAccessToken: null, encryptedRefreshToken: null, disconnectedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(squareConnections.status, "connected"), ne(squareConnections.merchantId, tokens.merchantId)));
    const [existing] = await tx.select().from(squareConnections)
      .where(eq(squareConnections.merchantId, tokens.merchantId)).limit(1);
    if (existing) await tx.update(squareConnections).set(values).where(eq(squareConnections.id, existing.id));
    else await tx.insert(squareConnections).values(values);
    await tx.insert(auditLogs).values({
      userId, action: "SQUARE_CONNECT", entityType: "square_connection",
      changes: { merchantId: tokens.merchantId, scopes: tokens.scopes },
    });
    // Audit High 2: reconnecting clears the disconnect pause only when the
    // merchant (and any retained location) matches the charging env
    // credentials; location is checked again at select/publish.
    const mismatch = squareIdentityProblems({
      env: { ...env, NODE_ENV: "development" },
      connection: { merchantId: tokens.merchantId, locationId: existing?.locationId ?? null },
      oauthConfigured: true,
    });
    if (!mismatch.length) {
      await setMoneyGatePause(tx, { paused: false, reason: null, at: new Date().toISOString() });
    } else {
      await setMoneyGatePause(tx, { paused: true, reason: "square_merchant_mismatch", at: new Date().toISOString() });
    }
  });
  return getSquareConnectionStatus(env);
}

export async function getActiveSquareConnection() {
  const db = await requireDb();
  const [row] = await db.select().from(squareConnections)
    .where(eq(squareConnections.status, "connected"))
    .orderBy(desc(squareConnections.updatedAt)).limit(1);
  return row ?? null;
}

export async function getSquareConnectionStatus(env: NodeJS.ProcessEnv = process.env) {
  const missingEnv = squareOAuthMissingEnv(env);
  let row: any = null;
  try { row = await getActiveSquareConnection(); } catch { row = null; }
  return {
    configured: missingEnv.length === 0,
    missingEnv,
    connected: !!row?.encryptedAccessToken,
    merchantId: row?.merchantId ?? null,
    locationId: row?.locationId ?? null,
    locationName: row?.locationName ?? null,
    scopes: row?.scopes ? String(row.scopes).split(" ").filter(Boolean) : [],
    tokenExpiresAt: row?.tokenExpiresAt ?? null,
    connectedAt: row?.connectedAt ?? null,
  };
}

async function validAccessToken(env: NodeJS.ProcessEnv, fetchFn?: typeof fetch): Promise<{ row: any; accessToken: string }> {
  const row = await getActiveSquareConnection();
  if (!row?.encryptedAccessToken) throw new Error("Square is not connected yet");
  const expiresSoon = row.tokenExpiresAt && new Date(row.tokenExpiresAt).getTime() < Date.now() + 5 * 60 * 1000;
  if (expiresSoon && row.encryptedRefreshToken) {
    const refreshed = await refreshSquareOAuthToken({
      refreshToken: decryptSquareToken(row.encryptedRefreshToken, env), env, fetchFn,
    });
    const db = await requireDb();
    await db.update(squareConnections).set({
      encryptedAccessToken: encryptSquareToken(refreshed.accessToken, env),
      encryptedRefreshToken: refreshed.refreshToken ? encryptSquareToken(refreshed.refreshToken, env) : row.encryptedRefreshToken,
      tokenExpiresAt: refreshed.expiresAt, scopes: refreshed.scopes.join(" "), updatedAt: new Date(),
    }).where(eq(squareConnections.id, row.id));
    return { row, accessToken: refreshed.accessToken };
  }
  if (expiresSoon) throw new Error("Square connection expired; reconnect Square");
  return { row, accessToken: decryptSquareToken(row.encryptedAccessToken, env) };
}

export async function listSquareLocations(env: NodeJS.ProcessEnv = process.env, fetchFn?: typeof fetch) {
  const { accessToken } = await validAccessToken(env, fetchFn);
  return fetchSquareLocations({ accessToken, env, fetchFn });
}

export async function selectSquareLocation(locationId: string, userId: number, env: NodeJS.ProcessEnv = process.env, fetchFn?: typeof fetch) {
  const locations = await listSquareLocations(env, fetchFn);
  const location = locations.find((l) => l.id === locationId);
  if (!location) throw new Error("That Square location was not found on the connected account");
  const db = await requireDb();
  const row = await getActiveSquareConnection();
  if (!row) throw new Error("Square is not connected yet");
  await db.transaction(async (tx: any) => {
    await tx.update(squareConnections)
      .set({ locationId: location.id, locationName: location.name, updatedAt: new Date() })
      .where(eq(squareConnections.id, row.id));
    await tx.insert(auditLogs).values({
      userId, action: "SQUARE_SELECT_LOCATION", entityType: "square_connection", entityId: row.id,
      changes: { locationId: location.id, locationName: location.name },
    });
    const mismatch = squareIdentityProblems({
      env: { ...env, NODE_ENV: "development" },
      connection: { merchantId: row.merchantId, locationId: location.id },
      oauthConfigured: true,
    });
    await setMoneyGatePause(tx, mismatch.length
      ? { paused: true, reason: "square_location_mismatch", at: new Date().toISOString() }
      : { paused: false, reason: null, at: new Date().toISOString() });
  });
  return getSquareConnectionStatus(env);
}

export async function disconnectSquare(userId: number, env: NodeJS.ProcessEnv = process.env) {
  const db = await requireDb();
  const row = await getActiveSquareConnection();
  if (row) {
    // Audit Highs 2-3: disconnect pauses env checkout (the env token would
    // otherwise keep charging) and outstanding links are deactivated below.
    await db.transaction(async (tx: any) => {
      await tx.update(squareConnections).set({
        status: "disconnected", encryptedAccessToken: null, encryptedRefreshToken: null,
        disconnectedAt: new Date(), updatedAt: new Date(),
      }).where(eq(squareConnections.id, row.id));
      await tx.insert(auditLogs).values({
        userId, action: "SQUARE_DISCONNECT", entityType: "square_connection", entityId: row.id,
        changes: { merchantId: row.merchantId },
      });
      await setMoneyGatePause(tx, {
        paused: true, reason: "square_disconnected", at: new Date().toISOString(),
      });
    });
    await deactivateOutstandingPaymentLinks({ reason: "store_paused", env }).catch(() => null);
  }
  return getSquareConnectionStatus(env);
}

export async function loadLocalCatalog(): Promise<LocalProduct[]> {
  const db = await requireDb();
  const productRows = await db.select().from(products);
  const variantRows = await db.select().from(productVariants);
  const byProduct = new Map<number, LocalVariant[]>();
  for (const v of variantRows) {
    const list = byProduct.get(v.productId) ?? [];
    list.push({
      id: v.id, productId: v.productId, name: v.name, color: v.color ?? null, size: v.size ?? null,
      sku: v.sku ?? null, priceModifierCents: decimalToCents(v.priceModifier),
      squareVariationId: v.squareVariationId ?? null, squareImportHash: v.squareImportHash ?? null,
    });
    byProduct.set(v.productId, list);
  }
  return productRows.map((p: any) => ({
    id: p.id, name: p.name, description: p.description ?? null, category: p.category ?? null,
    basePriceCents: decimalToCents(p.basePrice), sku: p.sku ?? null,
    imageUrl: p.squareImageUrl ?? p.imageUrl ?? null, status: p.status ?? null,
    squareItemId: p.squareItemId ?? null, squareImportHash: p.squareImportHash ?? null,
    variants: (byProduct.get(p.id) ?? []).sort((a, b) =>
      String(a.squareVariationId ?? a.id).localeCompare(String(b.squareVariationId ?? b.id))),
  }));
}

export async function previewSquareCatalogImport(env: NodeJS.ProcessEnv = process.env, fetchFn?: typeof fetch) {
  const { accessToken } = await validAccessToken(env, fetchFn);
  const [objects, local] = await Promise.all([
    fetchSquareCatalog({ accessToken, env, fetchFn }),
    loadLocalCatalog(),
  ]);
  const items = previewSquareImport(mapSquareCatalog(objects), local);
  return {
    items,
    counts: {
      create: items.filter((i) => i.action === "create").length,
      update: items.filter((i) => i.action === "update").length,
      unchanged: items.filter((i) => i.action === "unchanged").length,
      conflict: items.filter((i) => i.action === "conflict").length,
      archive: items.filter((i) => i.action === "archive").length,
    },
  };
}

export async function applySquareCatalogImport(opts: {
  approvedSquareItemIds: string[];
  forceSquareItemIds?: string[];
  actorUserId: number;
  env?: NodeJS.ProcessEnv;
  fetchFn?: typeof fetch;
}) {
  const env = opts.env ?? process.env;
  const approved = new Set(opts.approvedSquareItemIds);
  const force = new Set(opts.forceSquareItemIds ?? []);
  if (!approved.size) throw new Error("Approve at least one Square product to import");
  const preview = await previewSquareCatalogImport(env, opts.fetchFn);
  const db = await requireDb();
  const connection = await getActiveSquareConnection();
  const result = { created: 0, updated: 0, unchanged: 0, skipped: 0, conflicts: 0, archived: 0, items: [] as any[] };
  const linkSweepProductIds: number[] = [];

  await db.transaction(async (tx: any) => {
    const decisions = planSquareImportApply(preview.items, Array.from(approved), Array.from(force));
    for (const { item, outcome, reason } of decisions) {
      const draft = item.draft;
      if (outcome === "skipped") {
        result.skipped++;
        result.items.push({ squareItemId: draft.squareItemId, name: draft.name, outcome, reason });
        continue;
      }
      if (outcome === "unchanged") {
        result.unchanged++;
        result.items.push({ squareItemId: draft.squareItemId, name: draft.name, outcome, localProductId: item.localProductId });
        continue;
      }
      if (outcome === "conflict") {
        result.conflicts++;
        result.items.push({ squareItemId: draft.squareItemId, name: draft.name, outcome, reason, localProductId: item.localProductId });
        continue;
      }
      if (outcome === "archive" && item.localProductId) {
        // Deleted in Square + owner approved: archive product and options
        // so neither stays purchasable; links swept after commit.
        await tx.update(products).set({ status: "archived", updatedAt: new Date() })
          .where(eq(products.id, item.localProductId));
        await tx.update(productVariants).set({ status: "archived", updatedAt: new Date() })
          .where(eq(productVariants.productId, item.localProductId));
        result.archived++;
        linkSweepProductIds.push(item.localProductId);
        result.items.push({ squareItemId: draft.squareItemId, name: draft.name, outcome: "archived", localProductId: item.localProductId });
        continue;
      }
      // SKU collisions with a different local row cannot be forced past the
      // unique constraint; skip as a conflict instead of failing the run.
      const skuConflict = await findSkuConflict(tx, draft, item.localProductId);
      if (skuConflict) {
        result.conflicts++;
        result.items.push({ squareItemId: draft.squareItemId, name: draft.name, outcome: "conflict", reason: skuConflict, localProductId: item.localProductId });
        continue;
      }
      const productValues = {
        name: draft.name, description: draft.description, category: draft.category,
        basePrice: centsToDecimal(draft.basePriceCents), sku: draft.sku,
        squareItemId: draft.squareItemId, squareImageUrl: draft.imageUrl,
        squareImportHash: draft.importHash, squareImportedAt: new Date(), updatedAt: new Date(),
      };
      let productId = item.localProductId;
      if (productId) {
        // Audit High 4: an import update lands as draft (inactive), never
        // straight onto the live store past the publish snapshot. The
        // owner reviews and republishes to make it sellable again.
        await tx.update(products).set({ ...productValues, status: "inactive" }).where(eq(products.id, productId));
        result.updated++;
        linkSweepProductIds.push(productId);
      } else {
        const inserted: any = await tx.insert(products).values({ ...productValues, status: "inactive" });
        productId = Number(inserted?.[0]?.insertId ?? inserted?.insertId);
        if (!productId) throw new Error("Imported product did not return an id");
        result.created++;
      }
      for (const v of draft.variants) {
        const variantValues = {
          productId, name: v.name, color: v.color, size: v.size, sku: v.sku,
          priceModifier: centsToDecimal(v.priceModifierCents),
          squareVariationId: v.squareVariationId,
          squareImportHash: canonicalHash([v.squareVariationId, v.name, v.color, v.size, v.sku, v.priceModifierCents]),
          updatedAt: new Date(),
        };
        const [existing] = await tx.select().from(productVariants)
          .where(eq(productVariants.squareVariationId, v.squareVariationId)).limit(1);
        if (existing) await tx.update(productVariants).set(variantValues).where(eq(productVariants.id, existing.id));
        else await tx.insert(productVariants).values(variantValues);
      }
      // Options deleted from this Square item archive here too.
      const keptVariationIds = new Set(draft.variants.map((v) => v.squareVariationId));
      const localVariants = await tx.select().from(productVariants)
        .where(eq(productVariants.productId, productId));
      for (const lv of localVariants) {
        if (lv.squareVariationId && !keptVariationIds.has(lv.squareVariationId) && lv.status !== "archived") {
          await tx.update(productVariants).set({ status: "archived", updatedAt: new Date() })
            .where(eq(productVariants.id, lv.id));
        }
      }
      result.items.push({
        squareItemId: draft.squareItemId, name: draft.name,
        outcome: item.localProductId ? "updated" : "created", localProductId: productId,
      });
    }
    await tx.insert(squareImportRuns).values({
      connectionId: connection?.id ?? null, actorUserId: opts.actorUserId, status: "completed",
      createdCount: result.created, updatedCount: result.updated, unchangedCount: result.unchanged,
      skippedCount: result.skipped, conflictCount: result.conflicts, details: result.items,
    });
    await tx.insert(auditLogs).values({
      userId: opts.actorUserId, action: "SQUARE_CATALOG_IMPORT", entityType: "square_import",
      changes: {
        created: result.created, updated: result.updated, unchanged: result.unchanged,
        skipped: result.skipped, conflicts: result.conflicts, archived: result.archived,
      },
    });
  });
  // Archived/repriced-by-import products must not keep selling via old links.
  for (const productId of Array.from(new Set(linkSweepProductIds))) {
    await deactivateOutstandingPaymentLinks({ reason: "product_archived", productId, env }).catch(() => null);
  }
  return result;
}

async function findSkuConflict(tx: any, draft: SquareProductDraft, localProductId: number | null): Promise<string | null> {
  if (draft.sku) {
    const [row] = await tx.select().from(products).where(eq(products.sku, draft.sku)).limit(1);
    if (row && row.id !== localProductId) return "SKU " + draft.sku + " already belongs to another product here";
  }
  for (const v of draft.variants) {
    if (!v.sku) continue;
    const [row] = await tx.select().from(productVariants).where(eq(productVariants.sku, v.sku)).limit(1);
    if (row && row.squareVariationId !== v.squareVariationId) {
      return "Option SKU " + v.sku + " already belongs to another product option here";
    }
  }
  return null;
}

export async function getSwitchReadiness(env: NodeJS.ProcessEnv = process.env) {
  const status = await getSquareConnectionStatus(env);
  let importedProductCount = 0;
  let lastImportAt: Date | string | null = null;
  let ownerNotifyEmail = "";
  let businessHoursSet = false;
  try {
    const db = await requireDb();
    importedProductCount = (await loadLocalCatalog()).filter((p) => p.squareItemId).length;
    const [run] = await db.select().from(squareImportRuns).orderBy(desc(squareImportRuns.createdAt)).limit(1);
    lastImportAt = run?.createdAt ?? null;
  } catch { /* readiness reports blockers instead of throwing */ }
  try {
    const { getSettings } = await import("./opsStore");
    const settings: any = await getSettings();
    ownerNotifyEmail = settings.ownerNotifyEmail ?? "";
    businessHoursSet = !!(settings.businessHours?.start && settings.businessHours?.end);
    // Lane C store rules, when present, confirm the switch checklist.
    const storeRulesConfirmed = !!(
      settings.storeRulesConfirmed ||
      (settings.pickup && settings.delivery && settings.shipping && settings.turnaround)
    );
    return {
      ...buildSwitchReadiness({
        configured: status.configured, connected: status.connected, locationId: status.locationId,
        importedProductCount, lastImportAt, ownerNotifyEmail, businessHoursSet, storeRulesConfirmed,
      }),
      connection: status,
    };
  } catch {
    return {
      ...buildSwitchReadiness({
        configured: status.configured, connected: status.connected, locationId: status.locationId,
        importedProductCount, lastImportAt, ownerNotifyEmail, businessHoursSet, storeRulesConfirmed: false,
      }),
      connection: status,
    };
  }
}

import { randomUUID } from "crypto";
import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import { z } from "zod";
import {
  auditLogs,
  bundleItems,
  heldWebhookEvents,
  orderItems,
  orders,
  productVariants,
  products,
  refunds,
  sourcedProducts,
  supportTickets,
  systemSettings,
} from "../drizzle/schema";
import { getDb } from "./db";
import { getSettings } from "./opsStore";
import { paymentsKillSwitchEnv } from "./phase4";
import { formatCents, resolvePaymentMode, toCents } from "./pricing";
import { publishPaymentProblems } from "./moneyGates";
import { checkoutBlockers, defaultFulfillmentMethod, fulfillmentPolicyText } from "./pricing";
import { CONEW_CATALOG } from "../shared/conewCatalog";
import {
  DEFAULT_STORE_SETTINGS,
  OWNER_PUBLISH_STATE_KEY,
  OWNER_STORE_SETTINGS_KEY,
  confirmStoreSettings,
  mergeStoreSettings,
  parseStoreSettings,
  storeSettingsBlockers,
  storeSettingsPatchSchema,
  storeSettingsSchema,
  type StoreSettings,
  type StoreSettingsPatch,
} from "./storeSettings";

export type OwnerActor = {
  id: number;
  role: "user" | "management_admin" | "super_admin";
};

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export async function requireOwnerDb(): Promise<Db> {
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable — owner changes were not saved.",
    });
  }
  return db;
}


/**
 * Audit High 3/5 post-commit money cleanup. Dynamic import avoids the
 * payments <-> ownerSimple cycle. Never throws into the owner action that
 * already committed; failures are receipted/owner-notified downstream and
 * surfaced in the returned summary where the caller exposes one.
 */
async function sweepPaymentLinks(
  reason: "store_paused" | "product_archived" | "price_changed",
  scope: { productId?: number; variantId?: number } = {},
) {
  try {
    const { deactivateOutstandingPaymentLinks } = await import("./payments");
    return await deactivateOutstandingPaymentLinks({ reason, ...scope });
  } catch (err) {
    console.error(JSON.stringify({ event: "owner_link_sweep_failed", reason, ...scope,
      error: String((err as Error)?.message ?? err).slice(0, 300) }));
    return null;
  }
}

function isDuplicateKeyError(err: unknown): boolean {
  let e: any = err;
  for (let i = 0; i < 4 && e; i++) {
    if (e.code === "ER_DUP_ENTRY" || e.errno === 1062) return true;
    e = e.cause;
  }
  return false;
}

async function audit(
  tx: any,
  actor: OwnerActor,
  action: string,
  entityType: string,
  entityId: number | undefined,
  changes: unknown,
) {
  await tx.insert(auditLogs).values({
    userId: actor.id,
    action,
    entityType,
    entityId,
    changes,
  });
}

async function upsertSystemSetting(tx: any, key: string, value: unknown) {
  const [existing] = await tx
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, key))
    .limit(1);
  const serialized = JSON.stringify(value);
  if (existing) {
    await tx
      .update(systemSettings)
      .set({ value: serialized, type: "json", updatedAt: new Date() })
      .where(eq(systemSettings.key, key));
  } else {
    await tx.insert(systemSettings).values({ key, value: serialized, type: "json" });
  }
}

async function readSystemSetting(db: Db, key: string): Promise<unknown | null> {
  const [row] = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, key))
    .limit(1);
  if (!row) return null;
  if (!row.value || !row.value.trim()) throw new Error(`${key} row is empty`);
  return JSON.parse(row.value);
}

// ---------------------------------------------------------------------------
// Product editor inputs
// ---------------------------------------------------------------------------

const nullableText = (max: number) => z.string().trim().min(1).max(max).nullable();
const skuSchema = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, "SKU may use letters, numbers, dots, dashes, and underscores")
  .nullable();
const imageUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine(
    (v) => /^https?:\/\//i.test(v) || /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]+$/.test(v),
    "Image must be an http(s) URL or a site path like /products/shirt.webp",
  )
  .nullable();
const moneyCents = z.number().int().min(0).max(10_000_000);
const modifierCents = z.number().int().min(-10_000_000).max(10_000_000);

export const ownerVariantInputSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    color: nullableText(50).optional(),
    size: nullableText(50).optional(),
    material: nullableText(100).optional(),
    priceModifierCents: modifierCents.default(0),
    stock: z.number().int().min(0).max(1_000_000).default(0),
    sku: skuSchema.optional(),
    status: z.enum(["active", "archived"]).default("active"),
  })
  .strict();

export const ownerProductCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(255),
    description: nullableText(10000).optional(),
    category: nullableText(100).optional(),
    subcategory: nullableText(100).optional(),
    basePriceCents: moneyCents,
    imageUrl: imageUrlSchema.optional(),
    isCustomizable: z.boolean().default(true),
    sku: skuSchema.optional(),
    status: z.enum(["active", "inactive", "archived"]).default("inactive"),
    variants: z.array(ownerVariantInputSchema).max(100).default([]),
  })
  .strict();

export const ownerProductUpdateSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1).max(255).optional(),
    description: nullableText(10000).optional(),
    category: nullableText(100).optional(),
    subcategory: nullableText(100).optional(),
    basePriceCents: moneyCents.optional(),
    imageUrl: imageUrlSchema.optional(),
    isCustomizable: z.boolean().optional(),
    sku: skuSchema.optional(),
    status: z.enum(["active", "inactive", "archived"]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 1, { message: "Change at least one product field." });

export const ownerVariantCreateSchema = ownerVariantInputSchema
  .extend({ productId: z.number().int().positive() })
  .strict();

export const ownerVariantUpdateSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string().trim().min(1).max(100).optional(),
    color: nullableText(50).optional(),
    size: nullableText(50).optional(),
    material: nullableText(100).optional(),
    priceModifierCents: modifierCents.optional(),
    stock: z.number().int().min(0).max(1_000_000).optional(),
    sku: skuSchema.optional(),
    status: z.enum(["active", "archived"]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 1, { message: "Change at least one option field." });

export type OwnerProductCreate = z.infer<typeof ownerProductCreateSchema>;
export type OwnerProductUpdate = z.infer<typeof ownerProductUpdateSchema>;
export type OwnerVariantCreate = z.infer<typeof ownerVariantCreateSchema>;
export type OwnerVariantUpdate = z.infer<typeof ownerVariantUpdateSchema>;

export function serializeVariant(v: any) {
  return {
    id: v.id,
    productId: v.productId,
    name: v.name,
    color: v.color ?? null,
    size: v.size ?? null,
    material: v.material ?? null,
    priceModifierCents: toCents(v.priceModifier),
    stock: v.stock ?? 0,
    sku: v.sku ?? null,
    status: v.status ?? "active",
    createdAt: v.createdAt,
    updatedAt: v.updatedAt,
  };
}

export function serializeProduct(p: any, variants: any[] = []) {
  return {
    id: p.id,
    name: p.name,
    description: p.description ?? null,
    category: p.category ?? null,
    subcategory: p.subcategory ?? null,
    basePriceCents: toCents(p.basePrice),
    // Lane D import owns squareImageUrl; owner-entered image wins at integration.
    imageUrl: p.imageUrl ?? p.squareImageUrl ?? null,
    isCustomizable: p.isCustomizable ?? true,
    isSourced: p.isSourced ?? false,
    sku: p.sku ?? null,
    status: p.status ?? "inactive",
    variants: variants.map(serializeVariant),
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

async function assertSkuAvailable(
  tx: any,
  sku: string | null | undefined,
  own: { productId?: number; variantId?: number } = {},
) {
  if (!sku) return;
  const [product] = await tx.select().from(products).where(eq(products.sku, sku)).limit(1);
  if (product && product.id !== own.productId) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `SKU ${sku} already belongs to product “${product.name}”. Choose a different SKU.`,
    });
  }
  const [variant] = await tx
    .select()
    .from(productVariants)
    .where(eq(productVariants.sku, sku))
    .limit(1);
  if (variant && variant.id !== own.variantId) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `SKU ${sku} already belongs to product option “${variant.name}”. Choose a different SKU.`,
    });
  }
}

async function getProductRow(tx: any, id: number) {
  const [row] = await tx.select().from(products).where(eq(products.id, id)).limit(1);
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
  return row;
}

async function getVariantRow(tx: any, id: number) {
  const [row] = await tx
    .select()
    .from(productVariants)
    .where(eq(productVariants.id, id))
    .limit(1);
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Product option not found." });
  return row;
}

async function productWithVariants(db: Db, id: number) {
  const [product] = await db.select().from(products).where(eq(products.id, id)).limit(1);
  if (!product) throw new TRPCError({ code: "NOT_FOUND", message: "Product not found." });
  const variants = await db
    .select()
    .from(productVariants)
    .where(eq(productVariants.productId, id))
    .orderBy(productVariants.id);
  return serializeProduct(product, variants);
}

export async function listOwnerProducts(input: {
  status?: "active" | "inactive" | "archived";
  search?: string;
  limit: number;
  offset: number;
}) {
  const db = await requireOwnerDb();
  const conds: any[] = [];
  if (input.status) conds.push(eq(products.status, input.status));
  if (input.search) {
    const q = "%" + input.search.replace(/[%_\\]/g, "") + "%";
    conds.push(or(like(products.name, q), like(products.sku, q), like(products.category, q))!);
  }
  const where = conds.length ? and(...conds) : undefined;
  const rows = await db
    .select()
    .from(products)
    .where(where)
    .orderBy(desc(products.updatedAt), desc(products.id))
    .limit(input.limit)
    .offset(input.offset);
  const [agg] = await db.select({ n: count() }).from(products).where(where);
  const ids = rows.map((r) => r.id);
  const variants = ids.length
    ? await db.select().from(productVariants).where(inArray(productVariants.productId, ids))
    : [];
  const byProduct = new Map<number, any[]>();
  for (const v of variants) {
    const list = byProduct.get(v.productId) ?? [];
    list.push(v);
    byProduct.set(v.productId, list);
  }
  return {
    products: rows.map((p) => serializeProduct(p, byProduct.get(p.id) ?? [])),
    total: Number(agg?.n ?? 0),
  };
}

export async function getOwnerProduct(id: number) {
  return productWithVariants(await requireOwnerDb(), id);
}

export async function createOwnerProduct(actor: OwnerActor, input: OwnerProductCreate) {
  const db = await requireOwnerDb();
  try {
    const id = await db.transaction(async (tx: any) => {
      await assertSkuAvailable(tx, input.sku);
      const seenSkus = new Set<string>();
      for (const v of input.variants) {
        if (input.basePriceCents + v.priceModifierCents < 0) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `Option “${v.name}” would make the price negative.`,
          });
        }
        if (v.sku) {
          if (v.sku === input.sku || seenSkus.has(v.sku)) {
            throw new TRPCError({ code: "CONFLICT", message: `SKU ${v.sku} is used more than once.` });
          }
          seenSkus.add(v.sku);
          await assertSkuAvailable(tx, v.sku);
        }
      }
      const inserted: any = await tx.insert(products).values({
        name: input.name,
        description: input.description ?? null,
        category: input.category ?? null,
        subcategory: input.subcategory ?? null,
        basePrice: formatCents(input.basePriceCents),
        imageUrl: input.imageUrl ?? null,
        isCustomizable: input.isCustomizable,
        sku: input.sku ?? null,
        status: input.status,
      });
      const productId = Number(inserted?.[0]?.insertId ?? inserted?.insertId ?? 0);
      if (!productId) throw new Error("Product creation did not return an id");
      for (const v of input.variants) {
        await tx.insert(productVariants).values({
          productId,
          name: v.name,
          color: v.color ?? null,
          size: v.size ?? null,
          material: v.material ?? null,
          priceModifier: formatCents(v.priceModifierCents),
          stock: v.stock,
          sku: v.sku ?? null,
          status: v.status,
        });
      }
      await audit(tx, actor, "OWNER_PRODUCT_CREATE", "product", productId, {
        name: input.name,
        basePriceCents: input.basePriceCents,
        status: input.status,
        variantCount: input.variants.length,
      });
      return productId;
    });
    return productWithVariants(db, id);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new TRPCError({ code: "CONFLICT", message: "That SKU is already in use. Choose a different SKU." });
    }
    throw err;
  }
}

export async function updateOwnerProduct(actor: OwnerActor, input: OwnerProductUpdate) {
  const db = await requireOwnerDb();
  let beforeProduct: any = null;
  try {
    await db.transaction(async (tx: any) => {
      const current = await getProductRow(tx, input.id);
      beforeProduct = current;
      if (input.sku !== undefined) await assertSkuAvailable(tx, input.sku, { productId: input.id });
      const nextBaseCents = input.basePriceCents ?? toCents(current.basePrice);
      if (input.basePriceCents !== undefined) {
        const variants = await tx
          .select()
          .from(productVariants)
          .where(eq(productVariants.productId, input.id));
        const bad = variants.find((v: any) => nextBaseCents + toCents(v.priceModifier) < 0);
        if (bad) {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: `That price would make option “${bad.name}” negative.`,
          });
        }
      }
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      for (const key of ["name", "description", "category", "subcategory", "imageUrl", "isCustomizable", "sku", "status"] as const) {
        if (input[key] !== undefined) patch[key] = input[key];
      }
      if (input.basePriceCents !== undefined) patch.basePrice = formatCents(input.basePriceCents);
      await tx.update(products).set(patch).where(eq(products.id, input.id));
      await audit(tx, actor, "OWNER_PRODUCT_UPDATE", "product", input.id, {
        before: serializeProduct(current),
        patch: { ...input, id: undefined },
      });
    });
    // Audit High 3: archiving or repricing must kill outstanding links
    // that would still sell it at the old state/price.
    if (input.status === "archived" && beforeProduct?.status !== "archived") {
      await sweepPaymentLinks("product_archived", { productId: input.id });
    } else if (input.basePriceCents !== undefined && beforeProduct &&
        input.basePriceCents !== toCents(beforeProduct.basePrice)) {
      await sweepPaymentLinks("price_changed", { productId: input.id });
    }
    return productWithVariants(db, input.id);
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new TRPCError({ code: "CONFLICT", message: "That SKU is already in use. Choose a different SKU." });
    }
    throw err;
  }
}

export async function setOwnerProductStatus(
  actor: OwnerActor,
  id: number,
  status: "active" | "inactive" | "archived",
  action: string,
) {
  const db = await requireOwnerDb();
  await db.transaction(async (tx: any) => {
    const current = await getProductRow(tx, id);
    await tx.update(products).set({ status, updatedAt: new Date() }).where(eq(products.id, id));
    await audit(tx, actor, action, "product", id, { from: current.status, to: status });
  });
  if (status === "archived") await sweepPaymentLinks("product_archived", { productId: id });
  return productWithVariants(db, id);
}

export async function deleteOwnerProduct(actor: OwnerActor, id: number) {
  const db = await requireOwnerDb();
  await db.transaction(async (tx: any) => {
    const current = await getProductRow(tx, id);
    const [orderAgg] = await tx
      .select({ n: count() })
      .from(orderItems)
      .where(eq(orderItems.productId, id));
    if (Number(orderAgg?.n ?? 0) > 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This product has order history, so it cannot be deleted. Archive it instead.",
      });
    }
    const [bundleAgg] = await tx
      .select({ n: count() })
      .from(bundleItems)
      .where(eq(bundleItems.productId, id));
    const [sourcedAgg] = await tx
      .select({ n: count() })
      .from(sourcedProducts)
      .where(eq(sourcedProducts.productId, id));
    if (Number(bundleAgg?.n ?? 0) > 0 || Number(sourcedAgg?.n ?? 0) > 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This product is linked to a bundle or sourced listing. Archive it instead of deleting it.",
      });
    }
    await audit(tx, actor, "OWNER_PRODUCT_DELETE", "product", id, {
      name: current.name,
      sku: current.sku,
      status: current.status,
    });
    await tx.delete(products).where(eq(products.id, id));
  });
  return { id, deleted: true as const };
}

/** Pure plan for importing the staged conew/New Year catalog into the real DB catalog. */
export function stagingImportPlan(existingSkus: Iterable<string>) {
  const have = new Set(existingSkus);
  return CONEW_CATALOG.filter((item) => !have.has(item.sku));
}

/**
 * One-tap import of the 67 staged designs into the actual site catalog so
 * admin can edit prices/details/delete them. Idempotent by SKU; imported
 * products start inactive (hidden draft) — publishing stays owner-gated and
 * checkout fail-closed until store rules are confirmed.
 */
export async function importStagingCatalog(actor: OwnerActor) {
  const db = await requireOwnerDb();
  const existing = await db.select({ sku: products.sku }).from(products);
  const plan = stagingImportPlan(existing.map((r) => r.sku).filter(Boolean) as string[]);
  let imported = 0;
  await db.transaction(async (tx: any) => {
    for (const item of plan) {
      const inserted: any = await tx.insert(products).values({
        name: item.name, description: item.description, category: item.category,
        basePrice: item.basePrice, imageUrl: item.imageUrl, sku: item.sku,
        isCustomizable: true, status: "inactive",
      });
      const productId = Number(inserted?.[0]?.insertId ?? inserted?.insertId ?? 0);
      if (!productId) throw new Error("Staging import did not return a product id");
      const colors = item.colors?.length ? item.colors : [null];
      for (const size of item.sizes) for (const color of colors) {
        await tx.insert(productVariants).values({
          productId, name: [color, size].filter(Boolean).join(" / "),
          color, size, priceModifier: "0.00", stock: 0, status: "active",
          sku: `${item.sku}-${(color ?? "STD").slice(0, 3).toUpperCase()}-${size.replace(/[^A-Z0-9]/gi, "")}`,
        });
      }
      imported++;
    }
    await audit(tx, actor, "OWNER_STAGING_CATALOG_IMPORT", "product", 0, {
      imported, skipped: CONEW_CATALOG.length - plan.length, total: CONEW_CATALOG.length,
    });
  });
  return { imported, skipped: CONEW_CATALOG.length - plan.length, total: CONEW_CATALOG.length };
}

export async function createOwnerVariant(actor: OwnerActor, input: OwnerVariantCreate) {
  const db = await requireOwnerDb();
  try {
    const id = await db.transaction(async (tx: any) => {
      const product = await getProductRow(tx, input.productId);
      if (toCents(product.basePrice) + input.priceModifierCents < 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "That option would make the price negative." });
      }
      await assertSkuAvailable(tx, input.sku);
      const inserted: any = await tx.insert(productVariants).values({
        productId: input.productId,
        name: input.name,
        color: input.color ?? null,
        size: input.size ?? null,
        material: input.material ?? null,
        priceModifier: formatCents(input.priceModifierCents),
        stock: input.stock,
        sku: input.sku ?? null,
        status: input.status,
      });
      const variantId = Number(inserted?.[0]?.insertId ?? inserted?.insertId ?? 0);
      if (!variantId) throw new Error("Product option creation did not return an id");
      await audit(tx, actor, "OWNER_VARIANT_CREATE", "product_variant", variantId, {
        productId: input.productId,
        name: input.name,
        priceModifierCents: input.priceModifierCents,
        stock: input.stock,
      });
      return variantId;
    });
    return productWithVariants(db, input.productId).then((p) => ({
      product: p,
      variant: p.variants.find((v) => v.id === id),
    }));
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new TRPCError({ code: "CONFLICT", message: "That SKU is already in use. Choose a different SKU." });
    }
    throw err;
  }
}

export async function updateOwnerVariant(
  actor: OwnerActor,
  input: OwnerVariantUpdate,
  auditAction = "OWNER_VARIANT_UPDATE",
) {
  const db = await requireOwnerDb();
  let productId = 0;
  let beforeVariant: any = null;
  try {
    await db.transaction(async (tx: any) => {
      const current = await getVariantRow(tx, input.id);
      beforeVariant = current;
      productId = current.productId;
      const product = await getProductRow(tx, current.productId);
      const nextModifier = input.priceModifierCents ?? toCents(current.priceModifier);
      if (toCents(product.basePrice) + nextModifier < 0) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "That option would make the price negative." });
      }
      if (input.sku !== undefined) await assertSkuAvailable(tx, input.sku, { variantId: input.id });
      const patch: Record<string, unknown> = { updatedAt: new Date() };
      for (const key of ["name", "color", "size", "material", "stock", "sku", "status"] as const) {
        if (input[key] !== undefined) patch[key] = input[key];
      }
      if (input.priceModifierCents !== undefined) {
        patch.priceModifier = formatCents(input.priceModifierCents);
      }
      await tx.update(productVariants).set(patch).where(eq(productVariants.id, input.id));
      await audit(tx, actor, auditAction, "product_variant", input.id, {
        productId,
        before: serializeVariant(current),
        patch: { ...input, id: undefined },
      });
    });
    if (input.status === "archived" && beforeVariant?.status !== "archived") {
      await sweepPaymentLinks("product_archived", { variantId: input.id });
    } else if (input.priceModifierCents !== undefined && beforeVariant &&
        input.priceModifierCents !== toCents(beforeVariant.priceModifier)) {
      await sweepPaymentLinks("price_changed", { variantId: input.id });
    }
    const product = await productWithVariants(db, productId);
    return { product, variant: product.variants.find((v) => v.id === input.id) };
  } catch (err) {
    if (isDuplicateKeyError(err)) {
      throw new TRPCError({ code: "CONFLICT", message: "That SKU is already in use. Choose a different SKU." });
    }
    throw err;
  }
}

export async function setOwnerVariantStatus(
  actor: OwnerActor,
  id: number,
  status: "active" | "archived",
  action: string,
) {
  return updateOwnerVariant(actor, { id, status }, action);
}

export async function deleteOwnerVariant(actor: OwnerActor, id: number) {
  const db = await requireOwnerDb();
  let productId = 0;
  await db.transaction(async (tx: any) => {
    const current = await getVariantRow(tx, id);
    productId = current.productId;
    const [orderAgg] = await tx
      .select({ n: count() })
      .from(orderItems)
      .where(eq(orderItems.variantId, id));
    if (Number(orderAgg?.n ?? 0) > 0) {
      throw new TRPCError({
        code: "CONFLICT",
        message: "This option has order history, so it cannot be deleted. Archive it instead.",
      });
    }
    await audit(tx, actor, "OWNER_VARIANT_DELETE", "product_variant", id, {
      productId,
      name: current.name,
      sku: current.sku,
    });
    await tx.delete(productVariants).where(eq(productVariants.id, id));
  });
  return { id, productId, deleted: true as const };
}

// ---------------------------------------------------------------------------
// Store settings
// ---------------------------------------------------------------------------

export async function getOwnerStoreSettings(): Promise<{
  settings: StoreSettings;
  blockers: string[];
}> {
  const db = await requireOwnerDb();
  const raw = await readSystemSetting(db, OWNER_STORE_SETTINGS_KEY);
  const settings = raw === null ? DEFAULT_STORE_SETTINGS : parseStoreSettings(raw);
  return { settings, blockers: storeSettingsBlockers(settings) };
}

export async function updateOwnerStoreSettings(
  actor: OwnerActor,
  patch: StoreSettingsPatch,
  confirmStoreRules = false,
) {
  const db = await requireOwnerDb();
  let moneyChanged = false;
  const settings = await db.transaction(async (tx: any) => {
    const [row] = await tx
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, OWNER_STORE_SETTINGS_KEY))
      .limit(1);
    const current = row
      ? parseStoreSettings(JSON.parse(row.value))
      : DEFAULT_STORE_SETTINGS;
    let next = mergeStoreSettings(current, patch);
    if (confirmStoreRules) {
      try {
        next = confirmStoreSettings(next, actor.id);
      } catch (err) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: err instanceof Error ? err.message : "Store rules are not ready to confirm.",
        });
      }
    }
    moneyChanged =
      current.taxRateBps !== next.taxRateBps ||
      JSON.stringify(current.shipping) !== JSON.stringify(next.shipping) ||
      JSON.stringify((current as any).delivery) !== JSON.stringify((next as any).delivery);
    await upsertSystemSetting(tx, OWNER_STORE_SETTINGS_KEY, next);
    await audit(tx, actor, confirmStoreRules ? "OWNER_STORE_RULES_CONFIRM" : "OWNER_STORE_SETTINGS_UPDATE", "store_settings", undefined, {
      patch,
      storeRulesConfirmed: next.storeRulesConfirmed,
    });
    return next;
  });
  // Audit High 3: tax/fee changes stale outstanding link totals.
  if (moneyChanged) await sweepPaymentLinks("price_changed");
  return { settings, blockers: storeSettingsBlockers(settings) };
}

// ---------------------------------------------------------------------------
// Publish / pause / rollback
// ---------------------------------------------------------------------------

export const publishStates = ["draft", "preview", "live", "paused"] as const;
export type PublishState = (typeof publishStates)[number];
export type PublishAction = "preview" | "publish" | "pause" | "resume" | "rollback" | "draft";

const snapshotProductSchema = z
  .object({
    id: z.number().int().positive(),
    name: z.string(),
    description: z.string().nullable(),
    category: z.string().nullable(),
    subcategory: z.string().nullable(),
    basePriceCents: z.number().int().min(0),
    imageUrl: z.string().nullable(),
    isCustomizable: z.boolean(),
    sku: z.string().nullable(),
    status: z.enum(["active", "inactive", "archived"]),
  })
  .strict();
const snapshotVariantSchema = z
  .object({
    id: z.number().int().positive(),
    productId: z.number().int().positive(),
    name: z.string(),
    color: z.string().nullable(),
    size: z.string().nullable(),
    material: z.string().nullable(),
    priceModifierCents: z.number().int(),
    stock: z.number().int().min(0),
    sku: z.string().nullable(),
    status: z.enum(["active", "archived"]),
  })
  .strict();
const publishVersionSchema = z
  .object({
    id: z.string().min(1),
    number: z.number().int().positive(),
    action: z.enum(["publish", "rollback"]),
    sourceVersionId: z.string().nullable(),
    actorUserId: z.number().int().positive(),
    actorRole: z.enum(["management_admin", "super_admin"]),
    reason: z.string().nullable(),
    createdAt: z.string().datetime(),
    snapshot: z
      .object({
        settings: storeSettingsSchema,
        products: z.array(snapshotProductSchema),
        variants: z.array(snapshotVariantSchema),
      })
      .strict(),
  })
  .strict();
const publishRecordSchema = z
  .object({
    version: z.literal(1),
    state: z.enum(publishStates),
    currentVersionId: z.string().nullable(),
    versions: z.array(publishVersionSchema),
    updatedAt: z.string().datetime().nullable(),
    updatedByUserId: z.number().int().positive().nullable(),
    reason: z.string().nullable(),
  })
  .strict();

export type PublishVersion = z.infer<typeof publishVersionSchema>;
export type PublishRecord = z.infer<typeof publishRecordSchema>;

export const DEFAULT_PUBLISH_RECORD: PublishRecord = {
  version: 1,
  state: "draft",
  currentVersionId: null,
  versions: [],
  updatedAt: null,
  updatedByUserId: null,
  reason: null,
};

export function parsePublishRecord(value: unknown): PublishRecord {
  const parsed = publishRecordSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      "owner_publish_state is invalid: " +
        parsed.error.issues.map((i) => `${i.path.join(".") || "root"} ${i.message}`).join("; "),
    );
  }
  return parsed.data;
}

export function canPublishTransition(
  state: PublishState,
  action: PublishAction,
): { ok: boolean; reason?: string } {
  const allowed: Record<PublishAction, PublishState[]> = {
    preview: ["draft", "preview", "paused"],
    publish: ["draft", "preview", "live", "paused"],
    pause: ["live"],
    resume: ["paused"],
    rollback: ["live", "paused", "preview"],
    draft: ["draft", "preview", "paused"],
  };
  if (allowed[action].includes(state)) return { ok: true };
  return {
    ok: false,
    reason:
      action === "pause"
        ? "Sales can only be paused while the store is live."
        : action === "resume"
          ? "Sales can only be resumed while the store is paused."
          : action === "preview"
            ? "Preview is available before publishing or while sales are paused."
            : `Cannot ${action} while the store is ${state}.`,
  };
}

export async function getPublishRecord(db?: Db): Promise<PublishRecord> {
  const database = db ?? (await getDb());
  if (!database) return DEFAULT_PUBLISH_RECORD;
  const raw = await readSystemSetting(database, OWNER_PUBLISH_STATE_KEY);
  return raw === null ? DEFAULT_PUBLISH_RECORD : parsePublishRecord(raw);
}

/** Fail-closed gate used by payments: only a live published store may charge. */
export async function isStoreLiveForPayments(): Promise<boolean> {
  const record = await getPublishRecord();
  return record.state === "live";
}

async function setPaymentsKillSwitch(tx: any, paused: boolean) {
  const [row] = await tx
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, "ops_settings"))
    .limit(1);
  let current: Record<string, unknown> = {};
  if (row) {
    if (!row.value || !row.value.trim()) throw new Error("ops_settings row is empty");
    const parsed = JSON.parse(row.value);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("ops_settings is not an object");
    }
    current = parsed;
  }
  await upsertSystemSetting(tx, "ops_settings", {
    ...current,
    paymentsKillSwitch: paused,
    settingsVersion: 2,
  });
}

async function catalogSnapshot(
  tx: any,
): Promise<Pick<PublishVersion["snapshot"], "products" | "variants">> {
  const productRows = await tx.select().from(products).orderBy(products.id);
  const variantRows = await tx.select().from(productVariants).orderBy(productVariants.id);
  return {
    products: productRows.map((p: any) => ({
      id: p.id,
      name: p.name,
      description: p.description ?? null,
      category: p.category ?? null,
      subcategory: p.subcategory ?? null,
      basePriceCents: toCents(p.basePrice),
      imageUrl: p.imageUrl ?? p.squareImageUrl ?? null,
      isCustomizable: p.isCustomizable ?? true,
      sku: p.sku ?? null,
      status: p.status ?? "inactive",
    })),
    variants: variantRows.map((v: any) => ({
      id: v.id,
      productId: v.productId,
      name: v.name,
      color: v.color ?? null,
      size: v.size ?? null,
      material: v.material ?? null,
      priceModifierCents: toCents(v.priceModifier),
      stock: v.stock ?? 0,
      sku: v.sku ?? null,
      status: v.status ?? "active",
    })),
  };
}

async function applySnapshot(tx: any, snapshot: PublishVersion["snapshot"]) {
  await upsertSystemSetting(tx, OWNER_STORE_SETTINGS_KEY, snapshot.settings);

  const currentProducts = await tx.select().from(products);
  const currentVariants = await tx.select().from(productVariants);
  const snapshotProductIds = new Set(snapshot.products.map((p) => p.id));
  const snapshotVariantIds = new Set(snapshot.variants.map((v) => v.id));

  // Products/options created after the snapshot disappear from the live store
  // by archiving, never by destroying order-linked history.
  for (const p of currentProducts) {
    if (!snapshotProductIds.has(p.id) && p.status !== "archived") {
      await tx.update(products).set({ status: "archived", updatedAt: new Date() }).where(eq(products.id, p.id));
    }
  }
  for (const v of currentVariants) {
    if (!snapshotVariantIds.has(v.id) && (v.status ?? "active") !== "archived") {
      await tx
        .update(productVariants)
        .set({ status: "archived", stock: 0, updatedAt: new Date() })
        .where(eq(productVariants.id, v.id));
    }
  }

  // Clear SKUs first so restoring a moved SKU cannot collide mid-rollback.
  for (const p of snapshot.products) {
    const existing = currentProducts.find((row: any) => row.id === p.id);
    if (existing) {
      await tx.update(products).set({ sku: null, updatedAt: new Date() }).where(eq(products.id, p.id));
    }
  }
  for (const v of snapshot.variants) {
    const existing = currentVariants.find((row: any) => row.id === v.id);
    if (existing) {
      await tx.update(productVariants).set({ sku: null, updatedAt: new Date() }).where(eq(productVariants.id, v.id));
    }
  }

  for (const p of snapshot.products) {
    const values = {
      name: p.name,
      description: p.description,
      category: p.category,
      subcategory: p.subcategory,
      basePrice: formatCents(p.basePriceCents),
      imageUrl: p.imageUrl,
      isCustomizable: p.isCustomizable,
      sku: p.sku,
      status: p.status,
      updatedAt: new Date(),
    };
    const existing = currentProducts.find((row: any) => row.id === p.id);
    if (existing) await tx.update(products).set(values).where(eq(products.id, p.id));
    else await tx.insert(products).values({ id: p.id, ...values });
  }
  for (const v of snapshot.variants) {
    const values = {
      productId: v.productId,
      name: v.name,
      color: v.color,
      size: v.size,
      material: v.material,
      priceModifier: formatCents(v.priceModifierCents),
      stock: v.stock,
      sku: v.sku,
      status: v.status,
      updatedAt: new Date(),
    };
    const existing = currentVariants.find((row: any) => row.id === v.id);
    if (existing) await tx.update(productVariants).set(values).where(eq(productVariants.id, v.id));
    else await tx.insert(productVariants).values({ id: v.id, ...values });
  }
}

function publicPublishRecord(record: PublishRecord) {
  return {
    state: record.state,
    currentVersionId: record.currentVersionId,
    currentVersionNumber:
      record.versions.find((v) => v.id === record.currentVersionId)?.number ?? null,
    versionCount: record.versions.length,
    versions: record.versions.map((v) => ({
      id: v.id,
      number: v.number,
      action: v.action,
      sourceVersionId: v.sourceVersionId,
      actorUserId: v.actorUserId,
      actorRole: v.actorRole,
      reason: v.reason,
      createdAt: v.createdAt,
      productCount: v.snapshot.products.length,
      activeProductCount: v.snapshot.products.filter((p) => p.status === "active").length,
    })),
    updatedAt: record.updatedAt,
    updatedByUserId: record.updatedByUserId,
    reason: record.reason,
  };
}

export async function getOwnerPublishStatus() {
  const db = await requireOwnerDb();
  const [record, settingsResult, ops] = await Promise.all([
    getPublishRecord(db),
    getOwnerStoreSettings(),
    getSettings(),
  ]);
  const paymentsPaused =
    record.state !== "live" || ops.paymentsKillSwitch || paymentsKillSwitchEnv();
  return {
    ...publicPublishRecord(record),
    salesPaused: paymentsPaused,
    paymentsPaused,
    paymentMode: resolvePaymentMode(process.env, paymentsPaused),
    storeRulesConfirmed: settingsResult.settings.storeRulesConfirmed,
    blockers: settingsResult.blockers,
    paymentBlockers: await publishPaymentProblems(process.env, db).catch(
      () => ["Payment readiness could not be verified"],
    ),
  };
}

export async function transitionPublishState(
  actor: OwnerActor,
  action: PublishAction,
  reason?: string,
) {
  const db = await requireOwnerDb();
  const record = await db.transaction(async (tx: any) => {
    const [row] = await tx
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, OWNER_PUBLISH_STATE_KEY))
      .limit(1);
    const current: PublishRecord = row
      ? parsePublishRecord(JSON.parse(row.value))
      : DEFAULT_PUBLISH_RECORD;
    const check = canPublishTransition(current.state, action);
    if (!check.ok) throw new TRPCError({ code: "BAD_REQUEST", message: check.reason });

    // Audit Highs 1-2: going live requires real Square production payments
    // settling to the connected merchant/location, not demo/sandbox or a
    // disconnected/mismatched Square account.
    if (action === "publish" || action === "resume" || action === "rollback") {
      const paymentProblems = await publishPaymentProblems(process.env, tx as any);
      if (paymentProblems.length) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Payments are not ready for live sales. " + paymentProblems.join(" "),
        });
      }
    }

    const now = new Date();
    let next: PublishRecord = {
      ...current,
      updatedAt: now.toISOString(),
      updatedByUserId: actor.id,
      reason: reason?.trim() || null,
    };

    if (action === "preview") next.state = "preview";
    if (action === "draft") next.state = "draft";
    if (action === "pause") next.state = "paused";
    if (action === "resume") next.state = "live";

    if (action === "publish") {
      const [settingsRow] = await tx
        .select()
        .from(systemSettings)
        .where(eq(systemSettings.key, OWNER_STORE_SETTINGS_KEY))
        .limit(1);
      const settings = settingsRow
        ? parseStoreSettings(JSON.parse(settingsRow.value))
        : DEFAULT_STORE_SETTINGS;
      const blockers = storeSettingsBlockers(settings);
      if (!settings.storeRulesConfirmed || blockers.length) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message:
            "Confirm the store rules before publishing. " +
            (blockers.join(" ") || "Open Store settings and tap Confirm store rules."),
        });
      }
      const catalog = await catalogSnapshot(tx);
      if (!catalog.products.some((p) => p.status === "active")) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Add or restore at least one active product before publishing.",
        });
      }
      const version: PublishVersion = {
        id: randomUUID(),
        number: current.versions.length + 1,
        action: "publish",
        sourceVersionId: null,
        actorUserId: actor.id,
        actorRole: actor.role === "super_admin" ? "super_admin" : "management_admin",
        reason: reason?.trim() || null,
        createdAt: now.toISOString(),
        snapshot: { settings, ...catalog },
      };
      next = {
        ...next,
        state: "live",
        currentVersionId: version.id,
        versions: [...current.versions, version],
      };
    }

    if (action === "rollback") {
      if (current.versions.length < 2 || !current.currentVersionId) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "There is no earlier published version to roll back to yet.",
        });
      }
      const currentIndex = current.versions.findIndex((v) => v.id === current.currentVersionId);
      const source = currentIndex > 0 ? current.versions[currentIndex - 1] : undefined;
      if (!source) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "There is no earlier published version to roll back to yet.",
        });
      }
      await applySnapshot(tx, source.snapshot);
      const version: PublishVersion = {
        id: randomUUID(),
        number: current.versions.length + 1,
        action: "rollback",
        sourceVersionId: source.id,
        actorUserId: actor.id,
        actorRole: actor.role === "super_admin" ? "super_admin" : "management_admin",
        reason: reason?.trim() || null,
        createdAt: now.toISOString(),
        snapshot: source.snapshot,
      };
      next = {
        ...next,
        state: "live",
        currentVersionId: version.id,
        versions: [...current.versions, version],
      };
    }

    const live = next.state === "live";
    await setPaymentsKillSwitch(tx, !live);
    await upsertSystemSetting(tx, OWNER_PUBLISH_STATE_KEY, next);
    await audit(tx, actor, `OWNER_STORE_${action.toUpperCase()}`, "store_publish", undefined, {
      from: current.state,
      to: next.state,
      currentVersionId: next.currentVersionId,
      reason: reason?.trim() || null,
    });
    return next;
  });
  // Audit High 3: pausing/drafting deactivates outstanding payment links
  // so an old Square URL cannot keep taking money. Audit High 5: going
  // live replays held webhook events instead of waiting for a developer.
  let paymentLinks: Awaited<ReturnType<typeof sweepPaymentLinks>> = null;
  let heldReplay: { replayed: number; failed: number; outcomes: Record<string, number> } | { error: string } | null = null;
  if (record.state !== "live") {
    paymentLinks = await sweepPaymentLinks("store_paused");
  } else {
    // Publish/rollback can change prices or archive products: outstanding
    // links carry the old catalog total, so deactivate before replay.
    if (action === "publish" || action === "rollback") {
      paymentLinks = await sweepPaymentLinks("price_changed");
    }
    if (!paymentsKillSwitchEnv()) {
    try {
      const { replayHeldSquareEvents } = await import("./payments");
      heldReplay = await replayHeldSquareEvents();
    } catch (err) {
      heldReplay = { error: String((err as Error)?.message ?? err).slice(0, 300) };
    }
    }
  }
  return {
    ...publicPublishRecord(record),
    salesPaused: record.state !== "live" || paymentsKillSwitchEnv(),
    paymentsPaused: record.state !== "live" || paymentsKillSwitchEnv(),
    paymentLinks,
    heldReplay,
  };
}

export async function getPublishHistory() {
  const record = await getPublishRecord(await requireOwnerDb());
  return record.versions;
}

export async function getPublicStoreStatus() {
  try {
    const db = await getDb();
    if (!db) {
      return {
        state: "draft" as PublishState,
        acceptingOrders: false,
        salesPaused: true,
        message: "The store is not published yet.",
        saleBanner: { enabled: false, text: null },
        contactPhone: null,
        contactEmail: null,
        pickup: DEFAULT_STORE_SETTINGS.pickup,
        delivery: DEFAULT_STORE_SETTINGS.delivery,
        shipping: DEFAULT_STORE_SETTINGS.shipping,
        turnaround: null,
        policies: DEFAULT_STORE_SETTINGS.policies,
        taxRateBps: null,
        personalization: DEFAULT_STORE_SETTINGS.personalization,
        fulfillmentOptions: [],
        fulfillmentPolicy: fulfillmentPolicyText(DEFAULT_STORE_SETTINGS),
        checkoutReady: false,
        checkoutBlockers: checkoutBlockers(DEFAULT_STORE_SETTINGS, "shipping"),
      };
    }
    const [record, rawSettings, ops] = await Promise.all([
      getPublishRecord(db),
      readSystemSetting(db, OWNER_STORE_SETTINGS_KEY),
      getSettings(),
    ]);
    const settings = rawSettings === null ? DEFAULT_STORE_SETTINGS : parseStoreSettings(rawSettings);
    const paymentsPaused =
      record.state !== "live" || ops.paymentsKillSwitch || paymentsKillSwitchEnv();
    return {
      state: record.state,
      acceptingOrders: record.state === "live" && !paymentsPaused,
      salesPaused: paymentsPaused,
      message:
        record.state === "live" && !paymentsPaused
          ? "The store is open."
          : record.state === "paused"
            ? "Sales are paused right now."
            : "The store is not published yet.",
      saleBanner: settings.saleBanner,
      contactPhone: settings.contactPhone,
      contactEmail: settings.contactEmail,
      pickup: settings.pickup,
      delivery: settings.delivery,
      shipping: settings.shipping,
      turnaround: settings.turnaround,
      policies: settings.policies,
      taxRateBps: settings.taxRateBps,
      personalization: settings.personalization,
      fulfillmentOptions: [
        {
          method: "pickup" as const,
          enabled: settings.pickup.enabled,
          feeCents: settings.pickup.enabled ? 0 : null,
          location: settings.pickup.location,
          hours: settings.pickup.hours,
        },
        {
          method: "delivery" as const,
          enabled: settings.delivery.enabled,
          feeCents: settings.delivery.feeCents,
          area: settings.delivery.area,
        },
        {
          method: "shipping" as const,
          enabled: settings.shipping.enabled,
          feeCents: settings.shipping.feeCents,
          freeThresholdCents: settings.shipping.freeThresholdCents,
        },
      ],
      fulfillmentPolicy: fulfillmentPolicyText(settings),
      checkoutReady:
        record.state === "live" &&
        !paymentsPaused &&
        checkoutBlockers(settings, defaultFulfillmentMethod(settings)).length === 0,
      checkoutBlockers: checkoutBlockers(settings, defaultFulfillmentMethod(settings)),
    };
  } catch (err) {
    console.error("[owner] public store status unreadable - failing closed", err);
    return {
      state: "draft" as PublishState,
      acceptingOrders: false,
      salesPaused: true,
      message: "The store is not accepting orders right now.",
      saleBanner: { enabled: false, text: null },
      contactPhone: null,
      contactEmail: null,
      pickup: DEFAULT_STORE_SETTINGS.pickup,
      delivery: DEFAULT_STORE_SETTINGS.delivery,
      shipping: DEFAULT_STORE_SETTINGS.shipping,
      turnaround: null,
      policies: DEFAULT_STORE_SETTINGS.policies,
    };
  }
}

// ---------------------------------------------------------------------------
// Owner Simple summary
// ---------------------------------------------------------------------------

export interface OwnerSummaryInput {
  state: PublishState;
  paymentsPaused: boolean;
  storeRulesConfirmed: boolean;
  settingsBlockers: string[];
  newOrders: number;
  ordersToday: number;
  moneyTodayCents: number;
  unpaidOpen: number;
  heldPaymentEvents: number;
  pendingRefunds: number;
  openTickets: number;
  lowStockOptions: number;
  productCount: number;
  activeProductCount: number;
  recentOrders: Array<{
    id: number;
    orderNumber: string;
    status: string | null;
    paymentStatus: string | null;
    totalCents: number;
    createdAt: Date | string;
  }>;
}

export function buildOwnerSummary(input: OwnerSummaryInput) {
  const needsAttention: Array<{ kind: string; count: number; message: string }> = [];
  if (input.state !== "live") {
    needsAttention.push({
      kind: "publish",
      count: 1,
      message:
        input.state === "paused"
          ? "Sales are paused. Resume sales when you are ready."
          : "The new store is not published yet.",
    });
  } else if (input.paymentsPaused) {
    needsAttention.push({
      kind: "payments_paused",
      count: 1,
      message: "Payments are paused, so customers cannot finish checkout.",
    });
  }
  if (!input.storeRulesConfirmed) {
    needsAttention.push({
      kind: "store_rules",
      count: Math.max(1, input.settingsBlockers.length),
      message: input.settingsBlockers[0] ?? "Confirm the store rules before publishing.",
    });
  }
  if (input.heldPaymentEvents > 0) {
    needsAttention.push({
      kind: "payment_check",
      count: input.heldPaymentEvents,
      message: `${input.heldPaymentEvents} payment${input.heldPaymentEvents === 1 ? "" : "s"} need checking. Randy has the technical details.`,
    });
  }
  if (input.pendingRefunds > 0) {
    needsAttention.push({
      kind: "refunds",
      count: input.pendingRefunds,
      message: `${input.pendingRefunds} refund${input.pendingRefunds === 1 ? " is" : "s are"} still processing.`,
    });
  }
  if (input.openTickets > 0) {
    needsAttention.push({
      kind: "customer_messages",
      count: input.openTickets,
      message: `${input.openTickets} customer message${input.openTickets === 1 ? "" : "s"} need a reply.`,
    });
  }
  if (input.unpaidOpen > 0) {
    needsAttention.push({
      kind: "unpaid_orders",
      count: input.unpaidOpen,
      message: `${input.unpaidOpen} open order${input.unpaidOpen === 1 ? " has" : "s have"} not been paid yet.`,
    });
  }
  if (input.lowStockOptions > 0) {
    needsAttention.push({
      kind: "low_stock",
      count: input.lowStockOptions,
      message: `${input.lowStockOptions} product option${input.lowStockOptions === 1 ? " is" : "s are"} low on stock.`,
    });
  }
  if (input.activeProductCount === 0) {
    needsAttention.push({
      kind: "products",
      count: 1,
      message: "No active products are showing in the store.",
    });
  }

  const nextActions: string[] = [];
  if (input.newOrders > 0) nextActions.push("Review new orders");
  if (!input.storeRulesConfirmed) nextActions.push("Confirm store rules");
  if (input.state === "draft" || input.state === "preview") nextActions.push("Preview and publish the store");
  if (input.state === "paused") nextActions.push("Resume sales");
  if (input.activeProductCount === 0) nextActions.push("Add a product");
  if (nextActions.length === 0) nextActions.push("Check orders");

  return {
    state: input.state,
    salesPaused: input.paymentsPaused,
    paymentsPaused: input.paymentsPaused,
    newOrders: input.newOrders,
    ordersToday: input.ordersToday,
    moneyTodayCents: input.moneyTodayCents,
    productCount: input.productCount,
    activeProductCount: input.activeProductCount,
    needsAttention,
    nextActions,
    recentOrders: input.recentOrders,
  };
}

function startOfTodayChicago(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Chicago",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  // Chicago is UTC-5/-6; using 06:00 UTC is a safe start-of-day boundary for
  // owner summary counts without pulling in a timezone library.
  return new Date(Date.UTC(get("year"), get("month") - 1, get("day"), 6, 0, 0));
}

export async function getOwnerSummary() {
  const db = await requireOwnerDb();
  const start = startOfTodayChicago();
  const [record, settingsResult, ops] = await Promise.all([
    getPublishRecord(db),
    getOwnerStoreSettings(),
    getSettings(),
  ]);
  const paymentsPaused =
    record.state !== "live" || ops.paymentsKillSwitch || paymentsKillSwitchEnv();

  const [orderAgg] = await db
    .select({
      newOrders: sql<string>`coalesce(sum(case when (${orders.status} = 'pending' and ${orders.paymentStatus} in ('paid','partially_refunded')) or ${orders.status} in ('confirmed','processing') then 1 else 0 end), 0)`,
      unpaidOpen: sql<string>`coalesce(sum(case when ${orders.status} = 'pending' and (${orders.paymentStatus} is null or ${orders.paymentStatus} in ('unpaid','awaiting_payment')) then 1 else 0 end), 0)`,
    })
    .from(orders);
  const todayRows = await db
    .select()
    .from(orders)
    .where(gte(orders.createdAt, start))
    .orderBy(desc(orders.createdAt));
  const moneyTodayCents = todayRows
    .filter((o) => ["paid", "partially_refunded", "refunded"].includes(o.paymentStatus ?? ""))
    .reduce((sum, o) => sum + Math.max(0, toCents(o.total) - (o.refundedCents ?? 0)), 0);
  const [heldAgg] = await db
    .select({ n: count() })
    .from(heldWebhookEvents)
    .where(inArray(heldWebhookEvents.status, ["held", "failed", "dead_letter"]));
  const [refundAgg] = await db
    .select({ n: count() })
    .from(refunds)
    .where(eq(refunds.status, "pending"));
  const [ticketAgg] = await db
    .select({ n: count() })
    .from(supportTickets)
    .where(inArray(supportTickets.status, ["open", "in_progress"]));
  const [productAgg] = await db
    .select({
      total: count(),
      active: sql<string>`coalesce(sum(case when ${products.status} = 'active' then 1 else 0 end), 0)`,
    })
    .from(products);
  const [lowStockAgg] = await db
    .select({ n: count() })
    .from(productVariants)
    .innerJoin(products, eq(productVariants.productId, products.id))
    .where(
      and(
        eq(products.status, "active"),
        eq(productVariants.status, "active"),
        sql`${productVariants.stock} <= 2`,
      ),
    );
  const recent = await db
    .select({
      id: orders.id,
      orderNumber: orders.orderNumber,
      status: orders.status,
      paymentStatus: orders.paymentStatus,
      total: orders.total,
      createdAt: orders.createdAt,
    })
    .from(orders)
    .orderBy(desc(orders.createdAt), desc(orders.id))
    .limit(10);

  return buildOwnerSummary({
    state: record.state,
    paymentsPaused,
    storeRulesConfirmed: settingsResult.settings.storeRulesConfirmed,
    settingsBlockers: settingsResult.blockers,
    newOrders: Number(orderAgg?.newOrders ?? 0),
    ordersToday: todayRows.length,
    moneyTodayCents,
    unpaidOpen: Number(orderAgg?.unpaidOpen ?? 0),
    heldPaymentEvents: Number(heldAgg?.n ?? 0),
    pendingRefunds: Number(refundAgg?.n ?? 0),
    openTickets: Number(ticketAgg?.n ?? 0),
    lowStockOptions: Number(lowStockAgg?.n ?? 0),
    productCount: Number(productAgg?.total ?? 0),
    activeProductCount: Number(productAgg?.active ?? 0),
    recentOrders: recent.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      status: o.status,
      paymentStatus: o.paymentStatus,
      totalCents: toCents(o.total),
      createdAt: o.createdAt,
    })),
  });
}

export { storeSettingsPatchSchema };

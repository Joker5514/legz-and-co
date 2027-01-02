import { safeError } from "./logRedact";
import { eq, and, or, desc, asc, like, gte, lte, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  InsertUser,
  type InsertOrder,
  type InsertOrderItem,
  users,
  customers,
  products,
  productVariants,
  orders,
  orderItems,
  carts,
  cartItems,
  wishlists,
  referrals,
  loyaltyAccounts,
  supportTickets,
  auditLogs,
  bundles,
  bundleItems,
  sourcedProducts,
  addresses,
} from "../drizzle/schema";
import { assertVariantStock, normalizePersonalization, toCents, type PricedLine } from "./pricing";
import type { StoreSettings } from "./storeSettings";
import { ENV } from "./_core/env";
import { roleForOpenId } from "@shared/roles";
import { TRPCError } from "@trpc/server";

let _db: ReturnType<typeof drizzle> | null = null;

// Lazily create the drizzle instance so local tooling can run without a DB.
export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
    } catch (error) {
      console.warn("[Database] Failed to connect:", safeError(error));
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) {
    throw new Error("User openId is required for upsert");
  }

  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot upsert user: database not available");
    return;
  }

  try {
    const values: InsertUser = {
      openId: user.openId,
    };
    const updateSet: Record<string, unknown> = {};

    const textFields = ["name", "email", "loginMethod"] as const;
    type TextField = (typeof textFields)[number];

    const assignNullable = (field: TextField) => {
      const value = user[field];
      if (value === undefined) return;
      const normalized = value ?? null;
      values[field] = normalized;
      updateSet[field] = normalized;
    };

    textFields.forEach(assignNullable);

    if (user.lastSignedIn !== undefined) {
      values.lastSignedIn = user.lastSignedIn;
      updateSet.lastSignedIn = user.lastSignedIn;
    }
    if (user.role !== undefined) {
      values.role = user.role;
      updateSet.role = user.role;
    } else {
      const assigned = roleForOpenId(user.openId, {
        developerOpenId: ENV.developerOpenId,
        storeOwnerOpenId: ENV.storeOwnerOpenId,
        legacyOwnerOpenId: ENV.ownerOpenId,
      });
      // Revocation: env assignment is the only source of admin roles.
      // If this openId is no longer assigned, demote to "user" on the
      // next request/login instead of keeping a stale admin role in
      // the DB forever (audit High: role revocation).
      values.role = assigned ?? "user";
      updateSet.role = assigned ?? "user";
    }

    if (!values.lastSignedIn) {
      values.lastSignedIn = new Date();
    }

    if (Object.keys(updateSet).length === 0) {
      updateSet.lastSignedIn = new Date();
    }

    await db.insert(users).values(values).onDuplicateKeyUpdate({
      set: updateSet,
    });
  } catch (error) {
    console.error("[Database] Failed to upsert user:", safeError(error));
    throw error;
  }
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get user: database not available");
    return undefined;
  }

  const result = await db
    .select()
    .from(users)
    .where(eq(users.openId, openId))
    .limit(1);

  return result.length > 0 ? result[0] : undefined;
}

// ============================================================================
// CUSTOMER QUERIES
// ============================================================================

export async function getOrCreateCustomer(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const existing = await db
    .select()
    .from(customers)
    .where(eq(customers.userId, userId))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  // Create new customer. customers.userId is UNIQUE: if a concurrent first
  // request won the race, fall through and read its row.
  try {
    await db.insert(customers).values({ userId });
  } catch (err: any) {
    const dup = err?.code === "ER_DUP_ENTRY" || err?.errno === 1062 || err?.cause?.code === "ER_DUP_ENTRY" || err?.cause?.errno === 1062;
    if (!dup) throw err;
  }
  const created = await db
    .select()
    .from(customers)
    .where(eq(customers.userId, userId))
    .limit(1);

  return created[0];
}

// ============================================================================
// PRODUCT QUERIES
// ============================================================================

/** Public product shape: never leak Square import identity/hash. */
export function publicProduct(p: any) {
  const { squareItemId, squareImportHash, squareImportedAt, squareImageUrl, ...rest } = p;
  return { ...rest, imageUrl: p.imageUrl ?? squareImageUrl ?? null };
}

export async function getProducts(limit = 50, offset = 0) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get products: database not available");
    return [];
  }

  try {
    const rows = await db
      .select()
      .from(products)
      .where(eq(products.status, "active"))
      .limit(limit)
      .offset(offset);
    return rows.map((p: any) => publicProduct(p));
  } catch (error) {
    console.error("[Database] Failed to get products:", safeError(error));
    // Return empty array instead of throwing to allow page to load
    return [];
  }
}

export async function getProductById(id: number) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get product: database not available");
    return [];
  }

  try {
    const rows = await db.select().from(products)
      .where(and(eq(products.id, id), eq(products.status, "active"))).limit(1);
    return rows.map((p: any) => publicProduct(p));
  } catch (error) {
    console.error("[Database] Failed to get product by id:", safeError(error));
    return [];
  }
}

export async function getProductVariants(productId: number) {
  const db = await getDb();
  if (!db) {
    console.warn("[Database] Cannot get product variants: database not available");
    return [];
  }

  try {
    return await db
      .select()
      .from(productVariants)
      .where(and(eq(productVariants.productId, productId), eq(productVariants.status, "active")));
  } catch (error) {
    console.error("[Database] Failed to get product variants:", safeError(error));
    return [];
  }
}

// ============================================================================
// CART QUERIES
// ============================================================================

export async function getOrCreateCart(customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const existing = await db
    .select()
    .from(carts)
    .where(
      and(
        eq(carts.customerId, customerId),
        eq(carts.status, "active")
      )
    )
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  // Create new cart
  await db.insert(carts).values({ customerId, status: "active" });
  const created = await db
    .select()
    .from(carts)
    .where(
      and(
        eq(carts.customerId, customerId),
        eq(carts.status, "active")
      )
    )
    .limit(1);

  return created[0];
}

export async function getCartItems(cartId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.select().from(cartItems).where(eq(cartItems.cartId, cartId));
}

export async function addCartItem(
  cartId: number,
  productId: number,
  quantity: number,
  priceAtTime: string | number,
  variantId?: number,
  customizationData?: any
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.insert(cartItems).values({
    cartId,
    productId,
    variantId,
    quantity,
    priceAtTime: String(priceAtTime),
    customizationData,
  });
}

/** Returns the cart item only if it belongs to this customer, else null. */
export async function getOwnedCartItem(cartItemId: number, customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select({ item: cartItems })
    .from(cartItems)
    .innerJoin(carts, eq(cartItems.cartId, carts.id))
    .where(and(eq(cartItems.id, cartItemId), eq(carts.customerId, customerId)))
    .limit(1);
  return rows.length > 0 ? rows[0].item : null;
}

export async function removeCartItem(cartItemId: number, customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const owned = await getOwnedCartItem(cartItemId, customerId);
  if (!owned) throw new Error("Unauthorized");
  return db.delete(cartItems).where(eq(cartItems.id, cartItemId));
}

export async function updateCartItemQuantity(
  cartItemId: number,
  quantity: number,
  customerId: number
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const owned = await getOwnedCartItem(cartItemId, customerId);
  if (!owned) throw new Error("Unauthorized");
  return db
    .update(cartItems)
    .set({ quantity })
    .where(eq(cartItems.id, cartItemId));
}

/**
 * Price order/cart lines from the DB. Client money is never consulted.
 * Validates: product exists + active; when the product has active options
 * (size/color/material variants) one must be chosen and belong to the
 * product; personalization text is required when customization or the
 * paid name add-on is selected, and the add-on is priced only from the
 * owner-set fee in store settings (unset fee blocks, never $0).
 */
export async function priceItems(
  items: {
    productId: number;
    variantId?: number;
    quantity: number;
    personalization?: { text?: string | null; nameAddOn?: boolean; selected?: boolean } | null;
    customizationData?: unknown;
  }[],
  settings?: StoreSettings,
): Promise<PricedLine[]> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const lines: PricedLine[] = [];
  // Duplicate lines for one variant must not sum past its tracked stock.
  const variantQty = new Map<number, number>();
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 999) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Quantity must be a whole number between 1 and 999" });
    }
    const productRows = await db
      .select()
      .from(products)
      .where(eq(products.id, item.productId))
      .limit(1);
    const product = productRows[0];
    if (!product || product.status !== "active") {
      // Shopper-facing: BAD_REQUEST so the checkout can show the reason.
      throw new TRPCError({ code: "BAD_REQUEST", message: `Product ${item.productId} is not available` });
    }
    let unitCents = toCents(product.basePrice);
    let name = product.name;
    let variantSnapshot: PricedLine["variantSnapshot"] = null;
    if (item.variantId) {
      const variantRows = await db
        .select()
        .from(productVariants)
        .where(eq(productVariants.id, item.variantId))
        .limit(1);
      const variant = variantRows[0];
      if (!variant || variant.productId !== item.productId || (variant.status ?? "active") !== "active") {
        throw new TRPCError({ code: "BAD_REQUEST", message: `Variant ${item.variantId} does not belong to product ${item.productId}` });
      }
      // Tracked stock (>0) is enforced; 0 = made-to-order/untracked
      // (owner sets stock in admin to track a variant).
      const cumulative = (variantQty.get(variant.id) ?? 0) + item.quantity;
      variantQty.set(variant.id, cumulative);
      try {
        assertVariantStock({
          productName: product.name, variantName: variant.name,
          stock: variant.stock, quantity: cumulative,
        });
      } catch (e) {
        throw new TRPCError({ code: "BAD_REQUEST", message: e instanceof Error ? e.message : "Stock limit exceeded" });
      }
      unitCents += toCents(variant.priceModifier);
      name = `${product.name} (${variant.name})`;
      variantSnapshot = {
        id: variant.id,
        name: variant.name,
        color: variant.color ?? null,
        size: variant.size ?? null,
        material: variant.material ?? null,
      };
    } else {
      const activeVariants = await db
        .select({ id: productVariants.id })
        .from(productVariants)
        .where(and(eq(productVariants.productId, item.productId), eq(productVariants.status, "active")))
        .limit(1);
      if (activeVariants.length) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: `Choose a size/color/material option for ${product.name} before adding it to your order.`,
        });
      }
    }
    const personalization = normalizePersonalization(item);
    if (personalization.selected && !personalization.text) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: personalization.nameAddOn
          ? `Enter the name to print on ${product.name} — the paid name add-on needs the exact name.`
          : `Enter the personalization text for ${product.name}.`,
      });
    }
    if (personalization.text && product.isCustomizable === false) {
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: `${product.name} cannot be personalized.`,
      });
    }
    let nameAddOnFeeCents = 0;
    if (personalization.nameAddOn) {
      const fee = settings?.personalization?.nameAddOnFeeCents ?? null;
      if (fee === null) {
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The paid name add-on is not available yet: the store owner has not set its price.",
        });
      }
      nameAddOnFeeCents = fee;
      unitCents += fee;
    }
    if (unitCents < 0) throw new Error("Invalid product price");
    lines.push({
      productId: item.productId,
      variantId: item.variantId,
      quantity: item.quantity,
      unitCents,
      totalCents: unitCents * item.quantity,
      name,
      variantSnapshot,
      personalization,
      nameAddOnFeeCents,
    });
  }
  return lines;
}

export async function assertAddressOwned(addressId: number, customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db
    .select()
    .from(addresses)
    .where(and(eq(addresses.id, addressId), eq(addresses.customerId, customerId)))
    .limit(1);
  if (rows.length === 0) throw new Error("Unauthorized");
}

// ============================================================================
// ORDER QUERIES
// ============================================================================


export interface ShippingAddressInput {
  fullName: string;
  street1: string;
  street2?: string;
  city: string;
  state?: string;
  postalCode: string;
  country: string;
  phone?: string;
}

/**
 * C3 + M5: create the order, its items, the shipping address (when given
 * inline) and clear the customer's active cart in ONE transaction, so a
 * failure can't leave an order without items or a paid order without a
 * destination.
 */
export async function createOrderWithItems(
  customerId: number,
  input: {
    orderData: Omit<InsertOrder, "customerId" | "orderNumber" | "shippingAddressId">;
    shippingAddressId?: number;
    shippingAddress?: ShippingAddressInput;
    /** Pickup orders legitimately have no address; delivery/shipping require one (validated by caller). */
    addressRequired?: boolean;
    items: Omit<InsertOrderItem, "orderId">[];
    clearCart?: boolean;
  }
): Promise<{ id: number; orderNumber: string; shippingAddressId: number | null }> {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  return db.transaction(async (tx) => {
    let shippingAddressId: number | null = input.shippingAddressId ?? null;
    if (!shippingAddressId && input.shippingAddress) {
      const a: any = await tx.insert(addresses).values({ customerId, type: "shipping", ...input.shippingAddress });
      shippingAddressId = Number(a?.[0]?.insertId ?? 0);
      if (!shippingAddressId) throw new Error("Address creation failed");
    }
    if (!shippingAddressId && input.addressRequired !== false) {
      throw new Error("Shipping address is required");
    }
    const orderNumber = `ORD-${Date.now()}-${Math.random().toString(36).slice(2, 11).toUpperCase()}`;
    const result: any = await tx.insert(orders).values({ ...input.orderData, customerId, orderNumber, shippingAddressId });
    const id = Number(result?.[0]?.insertId ?? 0);
    if (!id) throw new Error("Order creation failed");
    await tx.insert(orderItems).values(input.items.map((i) => ({ ...i, orderId: id })));
    if (input.clearCart) {
      // Remove only what was ordered: lines added in another tab, or not part
      // of this order, stay in the cart.
      const remaining = new Map<string, number>();
      for (const i of input.items) {
        const k = i.productId + ":" + (i.variantId ?? "");
        remaining.set(k, (remaining.get(k) ?? 0) + (i.quantity ?? 1));
      }
      const active = await tx.select().from(carts).where(and(eq(carts.customerId, customerId), eq(carts.status, "active")));
      for (const c of active) {
        const lines = await tx.select().from(cartItems).where(eq(cartItems.cartId, c.id)).orderBy(asc(cartItems.id));
        let left = 0;
        for (const line of lines) {
          const k = line.productId + ":" + (line.variantId ?? "");
          const want = remaining.get(k) ?? 0;
          if (want <= 0) { left++; continue; }
          if (line.quantity <= want) {
            await tx.delete(cartItems).where(eq(cartItems.id, line.id));
            remaining.set(k, want - line.quantity);
          } else {
            await tx.update(cartItems).set({ quantity: line.quantity - want }).where(eq(cartItems.id, line.id));
            remaining.set(k, 0);
            left++;
          }
        }
        if (left === 0) await tx.update(carts).set({ status: "converted" }).where(eq(carts.id, c.id));
      }
    }
    return { id, orderNumber, shippingAddressId };
  });
}

export async function getAddressById(addressId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const rows = await db.select().from(addresses).where(eq(addresses.id, addressId)).limit(1);
  return rows[0] ?? null;
}

export async function getOrdersByCustomer(customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(orders)
    .where(eq(orders.customerId, customerId))
    .orderBy(desc(orders.createdAt));
}

export async function getOrderById(orderId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
}

export async function getOrderItems(orderId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.select().from(orderItems).where(eq(orderItems.orderId, orderId));
}


// ============================================================================
// WISHLIST QUERIES
// ============================================================================

export async function addToWishlist(customerId: number, productId: number, variantId?: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.insert(wishlists).values({
    customerId,
    productId,
    variantId,
  });
}

export async function removeFromWishlist(customerId: number, productId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .delete(wishlists)
    .where(
      and(
        eq(wishlists.customerId, customerId),
        eq(wishlists.productId, productId)
      )
    );
}

export async function getWishlist(customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.select().from(wishlists).where(eq(wishlists.customerId, customerId));
}

// ============================================================================
// REFERRAL QUERIES
// ============================================================================

export async function createReferral(referrerId: number, referralCode: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const expiresAt = new Date();
  expiresAt.setDate(expiresAt.getDate() + 90); // 90 days expiration

  return db.insert(referrals).values({
    referrerId,
    referralCode,
    status: "pending",
    expiresAt,
  });
}

export async function getReferralByCode(code: string) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(referrals)
    .where(eq(referrals.referralCode, code))
    .limit(1);
}

export async function getReferralsByReferrer(referrerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(referrals)
    .where(eq(referrals.referrerId, referrerId))
    .orderBy(desc(referrals.createdAt));
}

// ============================================================================
// LOYALTY QUERIES
// ============================================================================

export async function getOrCreateLoyaltyAccount(customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const existing = await db
    .select()
    .from(loyaltyAccounts)
    .where(eq(loyaltyAccounts.customerId, customerId))
    .limit(1);

  if (existing.length > 0) {
    return existing[0];
  }

  await db.insert(loyaltyAccounts).values({
    customerId,
    currentPoints: 0,
    lifetimePoints: 0,
    tier: "bronze",
  });

  const created = await db
    .select()
    .from(loyaltyAccounts)
    .where(eq(loyaltyAccounts.customerId, customerId))
    .limit(1);

  return created[0];
}

export async function addLoyaltyPoints(customerId: number, points: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const account = await getOrCreateLoyaltyAccount(customerId);
  if (!account) throw new Error("Loyalty account not found");

  const newCurrent = (account.currentPoints || 0) + points;
  const newLifetime = (account.lifetimePoints || 0) + points;

  return db
    .update(loyaltyAccounts)
    .set({
      currentPoints: newCurrent,
      lifetimePoints: newLifetime,
    })
    .where(eq(loyaltyAccounts.customerId, customerId));
}

// ============================================================================
// SUPPORT TICKET QUERIES
// ============================================================================

export async function createSupportTicket(
  customerId: number,
  subject: string,
  description: string,
  category?: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  const ticketNumber = `TKT-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

  return db.insert(supportTickets).values({
    customerId,
    ticketNumber,
    subject,
    description,
    category,
    status: "open",
    priority: "medium",
  });
}

export async function getSupportTicketsByCustomer(customerId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.customerId, customerId))
    .orderBy(desc(supportTickets.createdAt));
}

export async function getSupportTicketById(ticketId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(supportTickets)
    .where(eq(supportTickets.id, ticketId))
    .limit(1);
}

// ============================================================================
// AUDIT LOG QUERIES
// ============================================================================

export async function logAuditAction(
  userId: number,
  action: string,
  entityType: string,
  entityId?: number,
  changes?: any,
  ipAddress?: string,
  userAgent?: string
) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.insert(auditLogs).values({
    userId,
    action,
    entityType,
    entityId,
    changes,
    ipAddress,
    userAgent,
  });
}

export async function getAuditLogs(limit = 100, offset = 0, filter: { action?: string; search?: string } = {}) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");
  const conds = [];
  if (filter.action) conds.push(eq(auditLogs.action, filter.action));
  if (filter.search) {
    const q = "%" + filter.search.replace(/[%_\\]/g, "") + "%";
    conds.push(or(like(auditLogs.action, q), like(auditLogs.entityType, q))!);
  }
  return db
    .select()
    .from(auditLogs)
    .where(conds.length ? and(...conds) : undefined)
    // id breaks ties between entries sharing a timestamp so paging is stable.
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(limit)
    .offset(offset);
}

export async function getAuditLogActions(): Promise<string[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.selectDistinct({ action: auditLogs.action }).from(auditLogs).orderBy(asc(auditLogs.action)).limit(200);
  return rows.map((r) => r.action);
}

// ============================================================================
// BUNDLE QUERIES
// ============================================================================

export async function getBundles(limit = 50, offset = 0) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(bundles)
    .where(eq(bundles.isActive, true))
    .limit(limit)
    .offset(offset);
}

export async function getBundleById(bundleId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.select().from(bundles).where(and(eq(bundles.id, bundleId), eq(bundles.isActive, true))).limit(1);
}

export async function getBundleItems(bundleId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db.select().from(bundleItems).where(eq(bundleItems.bundleId, bundleId));
}

// ============================================================================
// SOURCED PRODUCTS QUERIES
// ============================================================================

export async function getSourcedProductsByProductId(productId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select()
    .from(sourcedProducts)
    .where(
      and(
        eq(sourcedProducts.productId, productId),
        eq(sourcedProducts.status, "active")
      )
    )
    .limit(1);
}

/**
 * Public sourced-product shape. sourceUrl/sourceCost/estimatedMargin/
 * marginPercentage are the store's sourcing economics and must never
 * reach a public procedure (audit High: margin leak).
 */
export const PUBLIC_SOURCED_PRODUCT_FIELDS = [
  "id", "productId", "retailPrice", "status", "reviewStatus",
] as const;

export async function getApprovedSourcedProducts(limit = 50, offset = 0) {
  const db = await getDb();
  if (!db) throw new Error("Database not available");

  return db
    .select({
      id: sourcedProducts.id,
      productId: sourcedProducts.productId,
      retailPrice: sourcedProducts.retailPrice,
      status: sourcedProducts.status,
      reviewStatus: sourcedProducts.reviewStatus,
    })
    .from(sourcedProducts)
    .where(
      and(
        eq(sourcedProducts.status, "active"),
        eq(sourcedProducts.reviewStatus, "approved")
      )
    )
    .limit(limit)
    .offset(offset);
}

// TODO: add more feature queries as your schema grows.

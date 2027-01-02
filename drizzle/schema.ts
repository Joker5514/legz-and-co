import {
  int,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  decimal,
  boolean,
  json,
  longtext,
  datetime,
  index,
} from "drizzle-orm/mysql-core";

/**
 * Core user table backing auth flow.
 * Extended with role-based access control for three-tier system.
 */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }).unique(),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "management_admin", "super_admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

/**
 * Customer profiles with extended information for e-commerce
 */
export const customers = mysqlTable("customers", {
  id: int("id").autoincrement().primaryKey(),
  // One customer row per user: getOrCreateCustomer races cannot duplicate it.
  userId: int("userId").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  phone: varchar("phone", { length: 20 }),
  dateOfBirth: datetime("dateOfBirth"),
  preferredLanguage: varchar("preferredLanguage", { length: 10 }).default("en"),
  marketingOptIn: boolean("marketingOptIn").default(true),
  adminNotes: text("adminNotes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Customer = typeof customers.$inferSelect;
export type InsertCustomer = typeof customers.$inferInsert;

/**
 * Products - core product catalog
 */
export const products = mysqlTable("products", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: longtext("description"),
  category: varchar("category", { length: 100 }),
  subcategory: varchar("subcategory", { length: 100 }),
  basePrice: decimal("basePrice", { precision: 10, scale: 2 }).notNull(),
  imageUrl: varchar("imageUrl", { length: 500 }),
  isCustomizable: boolean("isCustomizable").default(true),
  isSourced: boolean("isSourced").default(false),
  sku: varchar("sku", { length: 100 }).unique(),
  // Lane D Square import identity. Public/owner reads coalesce
  // imageUrl ?? squareImageUrl (owner-entered image wins).
  squareItemId: varchar("squareItemId", { length: 255 }).unique(),
  squareImageUrl: varchar("squareImageUrl", { length: 1000 }),
  squareImportHash: varchar("squareImportHash", { length: 64 }),
  squareImportedAt: timestamp("squareImportedAt"),
  status: mysqlEnum("status", ["active", "inactive", "archived"]).default("active"),
  // Supplier / inventory alerts (admin hub). Supplier link is owner-entered;
  // sale price is a manual price-watch flag, never scraped.
  supplierName: varchar("supplierName", { length: 255 }),
  supplierUrl: varchar("supplierUrl", { length: 1000 }),
  supplierSku: varchar("supplierSku", { length: 100 }),
  supplierCost: decimal("supplierCost", { precision: 10, scale: 2 }),
  supplierSalePrice: decimal("supplierSalePrice", { precision: 10, scale: 2 }),
  supplierSaleEndsAt: timestamp("supplierSaleEndsAt"),
  trackStock: boolean("trackStock").default(false),
  lowStockThreshold: int("lowStockThreshold").default(5),
  reorderQuantity: int("reorderQuantity").default(12),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Product = typeof products.$inferSelect;
export type InsertProduct = typeof products.$inferInsert;

/**
 * Product variants (colors, sizes, materials)
 */
export const productVariants = mysqlTable("productVariants", {
  id: int("id").autoincrement().primaryKey(),
  productId: int("productId").notNull().references(() => products.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 100 }).notNull(),
  color: varchar("color", { length: 50 }),
  size: varchar("size", { length: 50 }),
  material: varchar("material", { length: 100 }),
  priceModifier: decimal("priceModifier", { precision: 10, scale: 2 }).default("0"),
  stock: int("stock").default(0),
  sku: varchar("sku", { length: 100 }).unique(),
  status: mysqlEnum("status", ["active", "archived"]).default("active"),
  squareVariationId: varchar("squareVariationId", { length: 255 }).unique(),
  squareImportHash: varchar("squareImportHash", { length: 64 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type ProductVariant = typeof productVariants.$inferSelect;
export type InsertProductVariant = typeof productVariants.$inferInsert;

/**
 * Sourced products - products from external marketplaces
 */
export const sourcedProducts = mysqlTable("sourcedProducts", {
  id: int("id").autoincrement().primaryKey(),
  productId: int("productId").notNull().references(() => products.id, { onDelete: "cascade" }),
  sourceUrl: varchar("sourceUrl", { length: 500 }).notNull(),
  sourceMarketplace: varchar("sourceMarketplace", { length: 100 }).notNull(),
  sourceCost: decimal("sourceCost", { precision: 10, scale: 2 }).notNull(),
  retailPrice: decimal("retailPrice", { precision: 10, scale: 2 }).notNull(),
  estimatedMargin: decimal("estimatedMargin", { precision: 10, scale: 2 }),
  marginPercentage: decimal("marginPercentage", { precision: 5, scale: 2 }),
  lastPriceCheck: timestamp("lastPriceCheck"),
  priceMonitored: boolean("priceMonitored").default(true),
  status: mysqlEnum("status", ["active", "paused", "discontinued"]).default("active"),
  reviewStatus: mysqlEnum("reviewStatus", ["pending", "approved", "rejected"]).default("pending"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SourcedProduct = typeof sourcedProducts.$inferSelect;
export type InsertSourcedProduct = typeof sourcedProducts.$inferInsert;

/**
 * Addresses for customers (shipping and billing)
 */
export const addresses = mysqlTable("addresses", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").notNull().references(() => customers.id, { onDelete: "cascade" }),
  type: mysqlEnum("type", ["shipping", "billing", "both"]).notNull(),
  fullName: varchar("fullName", { length: 255 }).notNull(),
  street1: varchar("street1", { length: 255 }).notNull(),
  street2: varchar("street2", { length: 255 }),
  city: varchar("city", { length: 100 }).notNull(),
  state: varchar("state", { length: 100 }),
  postalCode: varchar("postalCode", { length: 20 }).notNull(),
  country: varchar("country", { length: 100 }).notNull(),
  phone: varchar("phone", { length: 20 }),
  isDefault: boolean("isDefault").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Address = typeof addresses.$inferSelect;
export type InsertAddress = typeof addresses.$inferInsert;

/**
 * Payment methods stored for customers
 */
export const paymentMethods = mysqlTable("paymentMethods", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").notNull().references(() => customers.id, { onDelete: "cascade" }),
  type: mysqlEnum("type", ["card", "bank_account", "digital_wallet"]).notNull(),
  provider: varchar("provider", { length: 100 }).notNull(),
  providerPaymentMethodId: varchar("providerPaymentMethodId", { length: 255 }).notNull(),
  lastFourDigits: varchar("lastFourDigits", { length: 4 }),
  expiryMonth: int("expiryMonth"),
  expiryYear: int("expiryYear"),
  isDefault: boolean("isDefault").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type PaymentMethod = typeof paymentMethods.$inferSelect;
export type InsertPaymentMethod = typeof paymentMethods.$inferInsert;

/**
 * Shopping carts
 */
export const carts = mysqlTable("carts", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").notNull().references(() => customers.id, { onDelete: "cascade" }),
  status: mysqlEnum("status", ["active", "abandoned", "converted"]).default("active"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Cart = typeof carts.$inferSelect;
export type InsertCart = typeof carts.$inferInsert;

/**
 * Cart items
 */
export const cartItems = mysqlTable("cartItems", {
  id: int("id").autoincrement().primaryKey(),
  cartId: int("cartId").notNull().references(() => carts.id, { onDelete: "cascade" }),
  productId: int("productId").notNull().references(() => products.id, { onDelete: "cascade" }),
  variantId: int("variantId").references(() => productVariants.id, { onDelete: "set null" }),
  quantity: int("quantity").notNull().default(1),
  customizationData: json("customizationData"),
  priceAtTime: decimal("priceAtTime", { precision: 10, scale: 2 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CartItem = typeof cartItems.$inferSelect;
export type InsertCartItem = typeof cartItems.$inferInsert;

/**
 * Wishlists / Favorites
 */
export const wishlists = mysqlTable("wishlists", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").notNull().references(() => customers.id, { onDelete: "cascade" }),
  productId: int("productId").notNull().references(() => products.id, { onDelete: "cascade" }),
  variantId: int("variantId").references(() => productVariants.id, { onDelete: "set null" }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type Wishlist = typeof wishlists.$inferSelect;
export type InsertWishlist = typeof wishlists.$inferInsert;

/**
 * Orders
 */
export const orders = mysqlTable("orders", {
  id: int("id").autoincrement().primaryKey(),
  // Nullable: in-person (POS) walk-in sales have no customer account.
  customerId: int("customerId").references(() => customers.id, { onDelete: "restrict" }),
  orderNumber: varchar("orderNumber", { length: 50 }).unique().notNull(),
  status: mysqlEnum("status", [
    "pending",
    "confirmed",
    "processing",
    "shipped",
    "delivered",
    "cancelled",
    "refunded",
  ]).default("pending"),
  subtotal: decimal("subtotal", { precision: 10, scale: 2 }).notNull(),
  shippingCost: decimal("shippingCost", { precision: 10, scale: 2 }).notNull(),
  taxCost: decimal("taxCost", { precision: 10, scale: 2 }).notNull(),
  discountAmount: decimal("discountAmount", { precision: 10, scale: 2 }).default("0"),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
  shippingAddressId: int("shippingAddressId").references(() => addresses.id, { onDelete: "set null" }),
  billingAddressId: int("billingAddressId").references(() => addresses.id, { onDelete: "set null" }),
  paymentMethodId: int("paymentMethodId").references(() => paymentMethods.id, { onDelete: "set null" }),
  // Square payment tracking (see drizzle/0002_legz_square.sql)
  paymentProvider: varchar("paymentProvider", { length: 50 }),
  paymentStatus: varchar("paymentStatus", { length: 50 }).default("unpaid"),
  squarePaymentId: varchar("squarePaymentId", { length: 255 }),
  squarePaymentLinkId: varchar("squarePaymentLinkId", { length: 255 }),
  squareOrderId: varchar("squareOrderId", { length: 255 }),
  squareCheckoutUrl: text("squareCheckoutUrl"),
  contactEmail: varchar("contactEmail", { length: 320 }),
  contactPhone: varchar("contactPhone", { length: 32 }),
  // Fulfillment choice validated against owner store settings at checkout.
  // shippingCost stores the fulfillment fee (pickup 0 / delivery / shipping).
  fulfillmentMethod: varchar("fulfillmentMethod", { length: 20 }).notNull().default("shipping"),
  fulfillmentDetails: json("fulfillmentDetails"),
  // Owner-confirmed settings snapshot at order time (owner alerts stripped),
  // so payment re-pricing never uses silently changed fees/tax.
  settingsSnapshot: json("settingsSnapshot"),
  refundedCents: int("refundedCents").notNull().default(0),
  // In-person POS (owner /owner/sell): channel "in_person" + how it was paid.
  channel: varchar("channel", { length: 20 }).notNull().default("online"), // online | in_person
  posMethod: varchar("posMethod", { length: 30 }), // tap_to_pay | terminal | payment_link | cash
  squareTerminalCheckoutId: varchar("squareTerminalCheckoutId", { length: 255 }),
  squareTerminalDeviceId: varchar("squareTerminalDeviceId", { length: 255 }),
  squareTerminalStatus: varchar("squareTerminalStatus", { length: 30 }),
  soldByUserId: int("soldByUserId"),
  walkInName: varchar("walkInName", { length: 255 }),
  paidAt: timestamp("paidAt"),
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (t) => [
  index("orders_squareOrderId_idx").on(t.squareOrderId),
  index("orders_squarePaymentId_idx").on(t.squarePaymentId),
  index("orders_status_idx").on(t.status, t.paymentStatus),
  index("orders_terminalCheckout_idx").on(t.squareTerminalCheckoutId),
  index("orders_channel_idx").on(t.channel, t.createdAt),
]);

export type Order = typeof orders.$inferSelect;
export type InsertOrder = typeof orders.$inferInsert;

/**
 * Order items
 */
export const orderItems = mysqlTable("orderItems", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
  // Nullable: POS custom-amount lines have no catalog product (customName).
  productId: int("productId").references(() => products.id, { onDelete: "restrict" }),
  customName: varchar("customName", { length: 255 }),
  variantId: int("variantId").references(() => productVariants.id, { onDelete: "set null" }),
  quantity: int("quantity").notNull(),
  customizationData: json("customizationData"),
  // Variant (size/color/material) and personalization as chosen at order
  // time, preserved even if the catalog later changes.
  variantSnapshot: json("variantSnapshot"),
  personalization: json("personalization"),
  pricePerUnit: decimal("pricePerUnit", { precision: 10, scale: 2 }).notNull(),
  totalPrice: decimal("totalPrice", { precision: 10, scale: 2 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type OrderItem = typeof orderItems.$inferSelect;
export type InsertOrderItem = typeof orderItems.$inferInsert;

/**
 * Order fulfillment tracking
 */
export const fulfillments = mysqlTable("fulfillments", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
  status: mysqlEnum("status", ["pending", "processing", "shipped", "delivered", "failed"]).default("pending"),
  trackingNumber: varchar("trackingNumber", { length: 100 }),
  carrier: varchar("carrier", { length: 100 }),
  estimatedDelivery: datetime("estimatedDelivery"),
  actualDelivery: datetime("actualDelivery"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Fulfillment = typeof fulfillments.$inferSelect;
export type InsertFulfillment = typeof fulfillments.$inferInsert;

/**
 * Referral program
 */
export const referrals = mysqlTable("referrals", {
  id: int("id").autoincrement().primaryKey(),
  referrerId: int("referrerId").notNull().references(() => customers.id, { onDelete: "cascade" }),
  refereeId: int("refereeId"),
  referralCode: varchar("referralCode", { length: 50 }).unique().notNull(),
  referralLink: varchar("referralLink", { length: 500 }),
  status: mysqlEnum("status", ["pending", "completed", "expired"]).default("pending"),
  rewardType: varchar("rewardType", { length: 100 }),
  rewardValue: decimal("rewardValue", { precision: 10, scale: 2 }),
  rewardClaimed: boolean("rewardClaimed").default(false),
  claimedAt: timestamp("claimedAt"),
  expiresAt: timestamp("expiresAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Referral = typeof referrals.$inferSelect;
export type InsertReferral = typeof referrals.$inferInsert;

/**
 * Loyalty points and rewards
 */
export const loyaltyAccounts = mysqlTable("loyaltyAccounts", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").notNull().unique().references(() => customers.id, { onDelete: "cascade" }),
  currentPoints: int("currentPoints").default(0),
  lifetimePoints: int("lifetimePoints").default(0),
  tier: mysqlEnum("tier", ["bronze", "silver", "gold", "platinum"]).default("bronze"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type LoyaltyAccount = typeof loyaltyAccounts.$inferSelect;
export type InsertLoyaltyAccount = typeof loyaltyAccounts.$inferInsert;

/**
 * Loyalty rewards catalog
 */
export const loyaltyRewards = mysqlTable("loyaltyRewards", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  pointsCost: int("pointsCost").notNull(),
  rewardType: varchar("rewardType", { length: 100 }).notNull(),
  rewardValue: decimal("rewardValue", { precision: 10, scale: 2 }),
  quantity: int("quantity"),
  status: mysqlEnum("status", ["active", "inactive"]).default("active"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type LoyaltyReward = typeof loyaltyRewards.$inferSelect;
export type InsertLoyaltyReward = typeof loyaltyRewards.$inferInsert;

/**
 * Spinner wheel configuration and spins
 */
export const spinnerWheels = mysqlTable("spinnerWheels", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  isActive: boolean("isActive").default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SpinnerWheel = typeof spinnerWheels.$inferSelect;
export type InsertSpinnerWheel = typeof spinnerWheels.$inferInsert;

/**
 * Spinner wheel segments/rewards
 */
export const spinnerSegments = mysqlTable("spinnerSegments", {
  id: int("id").autoincrement().primaryKey(),
  wheelId: int("wheelId").notNull().references(() => spinnerWheels.id, { onDelete: "cascade" }),
  rewardType: varchar("rewardType", { length: 100 }).notNull(),
  rewardValue: decimal("rewardValue", { precision: 10, scale: 2 }),
  rewardDescription: varchar("rewardDescription", { length: 255 }),
  probability: decimal("probability", { precision: 5, scale: 2 }).notNull(),
  position: int("position"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SpinnerSegment = typeof spinnerSegments.$inferSelect;
export type InsertSpinnerSegment = typeof spinnerSegments.$inferInsert;

/**
 * Spinner spins history
 */
export const spinnerSpins = mysqlTable("spinnerSpins", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").notNull().references(() => customers.id, { onDelete: "cascade" }),
  wheelId: int("wheelId").notNull().references(() => spinnerWheels.id, { onDelete: "cascade" }),
  segmentId: int("segmentId").notNull().references(() => spinnerSegments.id, { onDelete: "cascade" }),
  rewardClaimed: boolean("rewardClaimed").default(false),
  claimedAt: timestamp("claimedAt"),
  expiresAt: timestamp("expiresAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type SpinnerSpin = typeof spinnerSpins.$inferSelect;
export type InsertSpinnerSpin = typeof spinnerSpins.$inferInsert;

/**
 * Bundles - product bundles and recommendations
 */
export const bundles = mysqlTable("bundles", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  bundleType: varchar("bundleType", { length: 100 }).notNull(),
  bundlePrice: decimal("bundlePrice", { precision: 10, scale: 2 }).notNull(),
  savingsAmount: decimal("savingsAmount", { precision: 10, scale: 2 }),
  isActive: boolean("isActive").default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type Bundle = typeof bundles.$inferSelect;
export type InsertBundle = typeof bundles.$inferInsert;

/**
 * Bundle items
 */
export const bundleItems = mysqlTable("bundleItems", {
  id: int("id").autoincrement().primaryKey(),
  bundleId: int("bundleId").notNull().references(() => bundles.id, { onDelete: "cascade" }),
  productId: int("productId").notNull().references(() => products.id, { onDelete: "cascade" }),
  variantId: int("variantId").references(() => productVariants.id, { onDelete: "set null" }),
  quantity: int("quantity").default(1),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type BundleItem = typeof bundleItems.$inferSelect;
export type InsertBundleItem = typeof bundleItems.$inferInsert;

/**
 * Custom designs
 */
export const customDesigns = mysqlTable("customDesigns", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").notNull().references(() => customers.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }),
  designData: longtext("designData").notNull(),
  imageUrl: varchar("imageUrl", { length: 500 }),
  isTemplate: boolean("isTemplate").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type CustomDesign = typeof customDesigns.$inferSelect;
export type InsertCustomDesign = typeof customDesigns.$inferInsert;

/**
 * Support tickets
 */
export const supportTickets = mysqlTable("supportTickets", {
  id: int("id").autoincrement().primaryKey(),
  customerId: int("customerId").references(() => customers.id, { onDelete: "set null" }),
  ticketNumber: varchar("ticketNumber", { length: 50 }).unique().notNull(),
  subject: varchar("subject", { length: 255 }).notNull(),
  description: longtext("description").notNull(),
  category: varchar("category", { length: 100 }),
  priority: mysqlEnum("priority", ["low", "medium", "high", "urgent"]).default("medium"),
  status: mysqlEnum("status", ["open", "in_progress", "waiting_customer", "resolved", "closed"]).default("open"),
  assignedToUserId: int("assignedToUserId"),
  // Public contact intake: who to reply to (name + phone or email required
  // by the API), the order they mentioned, and whether the owner alert
  // actually went out through a configured provider.
  contactName: varchar("contactName", { length: 255 }),
  contactEmail: varchar("contactEmail", { length: 320 }),
  contactPhone: varchar("contactPhone", { length: 32 }),
  orderNumber: varchar("orderNumber", { length: 50 }),
  orderId: int("orderId").references(() => orders.id, { onDelete: "set null" }),
  alertStatus: varchar("alertStatus", { length: 30 }).default("not_configured"),
  alertDetail: text("alertDetail"),
  aiHandled: boolean("aiHandled").default(false),
  escalatedToHuman: boolean("escalatedToHuman").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  resolvedAt: timestamp("resolvedAt"),
});

export type SupportTicket = typeof supportTickets.$inferSelect;
export type InsertSupportTicket = typeof supportTickets.$inferInsert;

/**
 * Support ticket messages/comments
 */
export const ticketMessages = mysqlTable("ticketMessages", {
  id: int("id").autoincrement().primaryKey(),
  ticketId: int("ticketId").notNull().references(() => supportTickets.id, { onDelete: "cascade" }),
  authorId: int("authorId"),
  authorType: mysqlEnum("authorType", ["customer", "admin", "ai"]).notNull(),
  message: longtext("message").notNull(),
  isAiGenerated: boolean("isAiGenerated").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type TicketMessage = typeof ticketMessages.$inferSelect;
export type InsertTicketMessage = typeof ticketMessages.$inferInsert;

/**
 * Marketing campaigns
 */
export const marketingCampaigns = mysqlTable("marketingCampaigns", {
  id: int("id").autoincrement().primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  campaignType: varchar("campaignType", { length: 100 }).notNull(),
  status: mysqlEnum("status", ["draft", "pending_approval", "approved", "active", "paused", "completed"]).default("draft"),
  approvedBy: int("approvedBy"),
  startDate: datetime("startDate"),
  endDate: datetime("endDate"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type MarketingCampaign = typeof marketingCampaigns.$inferSelect;
export type InsertMarketingCampaign = typeof marketingCampaigns.$inferInsert;

/**
 * Social media posts
 */
export const socialPosts = mysqlTable("socialPosts", {
  id: int("id").autoincrement().primaryKey(),
  campaignId: int("campaignId"),
  platform: varchar("platform", { length: 100 }).notNull(),
  content: longtext("content").notNull(),
  imageUrl: varchar("imageUrl", { length: 500 }),
  status: mysqlEnum("status", ["draft", "pending_approval", "approved", "scheduled", "published", "failed"]).default("draft"),
  approvedBy: int("approvedBy"),
  publishedAt: timestamp("publishedAt"),
  platformPostId: varchar("platformPostId", { length: 255 }),
  engagement: int("engagement").default(0),
  scheduledFor: timestamp("scheduledFor"),
  linkUrl: varchar("linkUrl", { length: 500 }),
  hashtags: varchar("hashtags", { length: 500 }),
  errorMessage: text("errorMessage"),
  mode: varchar("mode", { length: 20 }).default("draft"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SocialPost = typeof socialPosts.$inferSelect;
export type InsertSocialPost = typeof socialPosts.$inferInsert;

/**
 * AI agent logs and actions
 */
export const aiAgentLogs = mysqlTable("aiAgentLogs", {
  id: int("id").autoincrement().primaryKey(),
  agentType: varchar("agentType", { length: 100 }).notNull(),
  action: varchar("action", { length: 255 }).notNull(),
  input: longtext("input"),
  output: longtext("output"),
  status: mysqlEnum("status", ["success", "failed", "pending"]).default("pending"),
  relatedEntityType: varchar("relatedEntityType", { length: 100 }),
  relatedEntityId: int("relatedEntityId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type AiAgentLog = typeof aiAgentLogs.$inferSelect;
export type InsertAiAgentLog = typeof aiAgentLogs.$inferInsert;

/**
 * Audit logs for admin actions
 */
export const auditLogs = mysqlTable("auditLogs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull(),
  action: varchar("action", { length: 255 }).notNull(),
  entityType: varchar("entityType", { length: 100 }).notNull(),
  entityId: int("entityId"),
  changes: json("changes"),
  ipAddress: varchar("ipAddress", { length: 45 }),
  userAgent: text("userAgent"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, (t) => [index("auditLogs_createdAt_idx").on(t.createdAt, t.id)]);

export type AuditLog = typeof auditLogs.$inferSelect;
export type InsertAuditLog = typeof auditLogs.$inferInsert;

/**
 * System settings and configuration
 */
export const systemSettings = mysqlTable("systemSettings", {
  id: int("id").autoincrement().primaryKey(),
  key: varchar("key", { length: 255 }).unique().notNull(),
  value: longtext("value"),
  type: varchar("type", { length: 50 }).notNull(),
  isProtected: boolean("isProtected").default(false),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export type SystemSetting = typeof systemSettings.$inferSelect;
export type InsertSystemSetting = typeof systemSettings.$inferInsert;

/**
 * Processed webhook events (idempotency across restarts)
 */
export const processedWebhookEvents = mysqlTable("processedWebhookEvents", {
  id: int("id").autoincrement().primaryKey(),
  provider: varchar("provider", { length: 50 }).notNull(),
  eventId: varchar("eventId", { length: 255 }).notNull().unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export type ProcessedWebhookEvent = typeof processedWebhookEvents.$inferSelect;
export type InsertProcessedWebhookEvent = typeof processedWebhookEvents.$inferInsert;

/** Phase 2 AI operations (see drizzle/0003_legz_ai_ops.sql) */
export const csConversations = mysqlTable("csConversations", {
  id: int("id").autoincrement().primaryKey(),
  sessionId: varchar("sessionId", { length: 128 }).notNull().unique(),
  channel: varchar("channel", { length: 50 }).notNull().default("website"),
  customerId: int("customerId"),
  contact: varchar("contact", { length: 255 }),
  status: mysqlEnum("status", ["open", "escalated", "resolved", "closed"]).default("open"),
  intent: varchar("intent", { length: 50 }),
  escalated: boolean("escalated").default(false),
  ticketId: int("ticketId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export const inboxMessages = mysqlTable("inboxMessages", {
  id: int("id").autoincrement().primaryKey(),
  channel: varchar("channel", { length: 50 }).notNull(),
  externalId: varchar("externalId", { length: 255 }).unique(),
  conversationId: int("conversationId"),
  senderId: varchar("senderId", { length: 255 }),
  senderName: varchar("senderName", { length: 255 }),
  body: longtext("body").notNull(),
  direction: mysqlEnum("direction", ["inbound", "outbound", "draft"]).default("inbound"),
  status: varchar("status", { length: 50 }).notNull().default("new"),
  intent: varchar("intent", { length: 50 }),
  aiReply: longtext("aiReply"),
  ticketId: int("ticketId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export const callLogs = mysqlTable("callLogs", {
  id: int("id").autoincrement().primaryKey(),
  callSid: varchar("callSid", { length: 128 }).unique(),
  fromNumber: varchar("fromNumber", { length: 50 }),
  toNumber: varchar("toNumber", { length: 50 }),
  transcript: longtext("transcript"),
  summary: text("summary"),
  intent: varchar("intent", { length: 50 }),
  outcome: varchar("outcome", { length: 100 }),
  escalated: boolean("escalated").default(false),
  durationSec: int("durationSec"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export const ownerNotifications = mysqlTable("ownerNotifications", {
  id: int("id").autoincrement().primaryKey(),
  type: varchar("type", { length: 50 }).notNull(),
  title: varchar("title", { length: 255 }).notNull(),
  body: text("body"),
  relatedType: varchar("relatedType", { length: 50 }),
  relatedId: int("relatedId"),
  isRead: boolean("isRead").default(false),
  dedupeKey: varchar("dedupeKey", { length: 255 }).unique(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export const kbEntries = mysqlTable("kbEntries", {
  id: int("id").autoincrement().primaryKey(),
  slug: varchar("slug", { length: 100 }).notNull().unique(),
  category: varchar("category", { length: 100 }).notNull().default("general"),
  title: varchar("title", { length: 255 }).notNull(),
  body: longtext("body").notNull(),
  enabled: boolean("enabled").default(true),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/** Phase 4 (see drizzle/0004_legz_phase4.sql) */
export const outboundReceipts = mysqlTable("outboundReceipts", {
  id: int("id").autoincrement().primaryKey(),
  kind: varchar("kind", { length: 50 }).notNull(),
  channel: varchar("channel", { length: 50 }).notNull(),
  target: varchar("target", { length: 255 }),
  status: varchar("status", { length: 50 }).notNull(),
  providerId: varchar("providerId", { length: 255 }),
  actor: varchar("actor", { length: 20 }).notNull().default("system"),
  relatedType: varchar("relatedType", { length: 50 }),
  relatedId: int("relatedId"),
  detail: text("detail"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export const contactOptOuts = mysqlTable("contactOptOuts", {
  id: int("id").autoincrement().primaryKey(),
  channel: varchar("channel", { length: 50 }).notNull(),
  contact: varchar("contact", { length: 255 }).notNull(),
  optedOut: boolean("optedOut").default(true),
  source: varchar("source", { length: 100 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export const outreachDrafts = mysqlTable("outreachDrafts", {
  id: int("id").autoincrement().primaryKey(),
  kind: varchar("kind", { length: 50 }).notNull(), // abandoned_cart | review_request | kb_faq
  channel: varchar("channel", { length: 50 }).notNull().default("email"),
  contact: varchar("contact", { length: 255 }),
  subject: varchar("subject", { length: 255 }),
  body: longtext("body").notNull(),
  status: varchar("status", { length: 50 }).notNull().default("pending_approval"),
  relatedType: varchar("relatedType", { length: 50 }),
  relatedId: int("relatedId"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export const productionJobs = mysqlTable("productionJobs", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull().unique().references(() => orders.id, { onDelete: "cascade" }),
  stage: varchar("stage", { length: 50 }).notNull().default("received"),
  checklist: json("checklist"),
  notes: text("notes"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export const productReviews = mysqlTable("productReviews", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "cascade" }),
  orderItemId: int("orderItemId").notNull().unique().references(() => orderItems.id, { onDelete: "cascade" }),
  productId: int("productId").notNull().references(() => products.id, { onDelete: "cascade" }),
  customerId: int("customerId").references(() => customers.id, { onDelete: "set null" }),
  rating: int("rating").notNull(),
  title: varchar("title", { length: 255 }),
  body: longtext("body").notNull(),
  displayName: varchar("displayName", { length: 100 }),
  status: varchar("status", { length: 50 }).notNull().default("pending"),
  featured: boolean("featured").default(false),
  flags: varchar("flags", { length: 255 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

/**
 * Refunds: one row per refund attempt. Order refund state is derived ONLY
 * from rows whose status is "completed" (set when Square reports COMPLETED).
 * idempotencyKey is a per-row UUID so two equal partial refunds stay distinct.
 */
export const refunds = mysqlTable("refunds", {
  id: int("id").autoincrement().primaryKey(),
  orderId: int("orderId").notNull().references(() => orders.id, { onDelete: "restrict" }),
  idempotencyKey: varchar("idempotencyKey", { length: 45 }).notNull().unique(),
  squareRefundId: varchar("squareRefundId", { length: 255 }).unique(),
  amountCents: int("amountCents").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("pending"), // pending | completed | failed | rejected
  actor: varchar("actor", { length: 20 }).notNull().default("owner"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type Refund = typeof refunds.$inferSelect;

/**
 * Verified webhook events received while the payments kill switch was ON,
 * plus dead-letter events that could not reconcile (amount_mismatch /
 * order_not_found). The full payload is persisted so the same idempotent
 * handler can replay it; dead-letters stay dead_letter until a replay
 * actually reconciles them.
 */
export const heldWebhookEvents = mysqlTable("heldWebhookEvents", {
  id: int("id").autoincrement().primaryKey(),
  provider: varchar("provider", { length: 50 }).notNull(),
  eventId: varchar("eventId", { length: 255 }).notNull().unique(),
  eventType: varchar("eventType", { length: 100 }).notNull(),
  payload: longtext("payload").notNull(),
  status: varchar("status", { length: 20 }).notNull().default("held"), // held | replayed | failed | dead_letter
  lastError: text("lastError"),
  replayedAt: timestamp("replayedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, (t) => [index("heldWebhookEvents_status_idx").on(t.status)]);
export type HeldWebhookEvent = typeof heldWebhookEvents.$inferSelect;

/**
 * Square OAuth connection for Heather's switch (Lane D). Access/refresh
 * tokens are stored ONLY as AES-256-GCM ciphertext; plaintext tokens and
 * the OAuth client secret must never be returned by an API or logged.
 */
export const squareConnections = mysqlTable("squareConnections", {
  id: int("id").autoincrement().primaryKey(),
  merchantId: varchar("merchantId", { length: 255 }).notNull().unique(),
  locationId: varchar("locationId", { length: 255 }),
  locationName: varchar("locationName", { length: 255 }),
  encryptedAccessToken: longtext("encryptedAccessToken"),
  encryptedRefreshToken: longtext("encryptedRefreshToken"),
  tokenExpiresAt: timestamp("tokenExpiresAt"),
  scopes: text("scopes"),
  status: varchar("status", { length: 30 }).notNull().default("connected"), // connected | disconnected
  connectedByUserId: int("connectedByUserId"),
  connectedAt: timestamp("connectedAt").defaultNow().notNull(),
  disconnectedAt: timestamp("disconnectedAt"),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type SquareConnection = typeof squareConnections.$inferSelect;

/** One-time, expiring OAuth CSRF states. Only the SHA-256 hash is stored. */
export const squareOAuthStates = mysqlTable("squareOAuthStates", {
  id: int("id").autoincrement().primaryKey(),
  stateHash: varchar("stateHash", { length: 64 }).notNull().unique(),
  userId: int("userId").notNull(),
  expiresAt: timestamp("expiresAt").notNull(),
  usedAt: timestamp("usedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Audit receipt for every approved Square catalog import apply. */
export const squareImportRuns = mysqlTable("squareImportRuns", {
  id: int("id").autoincrement().primaryKey(),
  connectionId: int("connectionId"),
  actorUserId: int("actorUserId").notNull(),
  status: varchar("status", { length: 30 }).notNull().default("completed"),
  createdCount: int("createdCount").notNull().default(0),
  updatedCount: int("updatedCount").notNull().default(0),
  unchangedCount: int("unchangedCount").notNull().default(0),
  skippedCount: int("skippedCount").notNull().default(0),
  conflictCount: int("conflictCount").notNull().default(0),
  details: json("details"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});
export type SquareImportRun = typeof squareImportRuns.$inferSelect;

/** Blog module posts (plugin: blog). Drafts admin-only; published public when module AUTO. */
export const blogPosts = mysqlTable("blogPosts", {
  id: int("id").autoincrement().primaryKey(),
  slug: varchar("slug", { length: 191 }).notNull().unique(),
  title: varchar("title", { length: 255 }).notNull(),
  excerpt: text("excerpt"),
  body: longtext("body").notNull(),
  status: mysqlEnum("status", ["draft", "published"]).default("draft").notNull(),
  authorUserId: int("authorUserId"),
  publishedAt: timestamp("publishedAt"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});
export type BlogPost = typeof blogPosts.$inferSelect;
export type InsertBlogPost = typeof blogPosts.$inferInsert;

/**
 * Server-side pricing. Money in the DB schema is decimal(10,2) dollars;
 * all arithmetic here is integer cents to avoid float drift.
 * Clients submit only product/variant IDs + quantities — never money.
 *
 * Tax, shipping/delivery fees, the free-shipping threshold, pickup rules
 * and the paid name add-on price all come from owner-confirmed store
 * settings (server/storeSettings.ts). There are NO hard-coded store facts
 * here: unconfirmed or incomplete settings block checkout plainly instead
 * of silently charging invented amounts.
 */
import type { StoreSettings } from "./storeSettings";
import { storeSettingsBlockers } from "./storeSettings";

export function toCents(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  const n = typeof value === "string" ? Number(value) : value;
  if (!Number.isFinite(n)) throw new Error(`Invalid money value: ${value}`);
  return Math.round(n * 100);
}

export function formatCents(cents: number): string {
  return (cents / 100).toFixed(2);
}

export type FulfillmentMethod = "pickup" | "delivery" | "shipping";
export const FULFILLMENT_METHODS = ["pickup", "delivery", "shipping"] as const;

export interface PersonalizationSelection {
  /** Exact text/name to print, trimmed. Null when none was chosen. */
  text: string | null;
  /** Customer selected the paid name add-on. */
  nameAddOn: boolean;
  /** Customer selected customization/personalization for this line. */
  selected: boolean;
}

export interface PricedLine {
  productId: number;
  variantId?: number;
  quantity: number;
  unitCents: number;
  totalCents: number;
  name: string;
  variantSnapshot?: {
    id: number;
    name: string;
    color: string | null;
    size: string | null;
    material: string | null;
  } | null;
  personalization?: PersonalizationSelection;
  /** Per-unit paid name add-on fee included in unitCents (0 when none). */
  nameAddOnFeeCents?: number;
}

export interface OrderTotals {
  subtotalCents: number;
  /** Fulfillment fee charged (pickup 0 / delivery fee / shipping fee). */
  fulfillmentCents: number;
  /** Back-compat alias of fulfillmentCents (orders.shippingCost column). */
  shippingCents: number;
  taxCents: number;
  discountCents: number;
  totalCents: number;
  fulfillmentMethod: FulfillmentMethod;
  taxRateBps: number;
}

/** First enabled fulfillment method, preferring shipping for back-compat. */
export function defaultFulfillmentMethod(settings: StoreSettings): FulfillmentMethod {
  if (settings.shipping.enabled) return "shipping";
  if (settings.delivery.enabled) return "delivery";
  if (settings.pickup.enabled) return "pickup";
  return "shipping";
}

/**
 * Plain-English reasons checkout cannot run for this fulfillment method.
 * Empty array = checkout may price an order. Unconfirmed rules always block:
 * the owner must confirm tax/fees/area/pickup facts before money moves.
 */
export function checkoutBlockers(
  settings: StoreSettings,
  method: FulfillmentMethod,
): string[] {
  const blockers: string[] = [];
  if (!settings.storeRulesConfirmed) {
    blockers.push(
      "Checkout is not available yet: the store owner has not confirmed the store rules (tax, fees, pickup/delivery/shipping).",
    );
    blockers.push(...storeSettingsBlockers(settings));
    return Array.from(new Set(blockers));
  }
  if (settings.taxRateBps === null) blockers.push("Confirm the tax rate.");
  if (method === "pickup") {
    if (!settings.pickup.enabled) blockers.push("Pickup is not offered right now.");
    else if (!settings.pickup.location || !settings.pickup.hours)
      blockers.push("Pickup location and hours are not set yet.");
  }
  if (method === "delivery") {
    if (!settings.delivery.enabled) blockers.push("Local delivery is not offered right now.");
    else if (!settings.delivery.area || settings.delivery.feeCents === null)
      blockers.push("The local delivery area and fee are not set yet.");
  }
  if (method === "shipping") {
    if (!settings.shipping.enabled) blockers.push("Shipping is not offered right now.");
    else if (settings.shipping.feeCents === null)
      blockers.push("The shipping fee is not set yet.");
  }
  return blockers;
}

export function fulfillmentFeeCents(
  settings: StoreSettings,
  method: FulfillmentMethod,
  subtotalCents: number,
): number {
  if (method === "pickup") return 0;
  if (method === "delivery") return settings.delivery.feeCents ?? 0;
  const fee = settings.shipping.feeCents ?? 0;
  const threshold = settings.shipping.freeThresholdCents;
  // Free at or above the owner-set threshold.
  return threshold !== null && subtotalCents >= threshold ? 0 : fee;
}

const dollars = (c: number) => "$" + (c / 100).toFixed(2).replace(/\.00$/, "");

/**
 * The only customer-facing fulfillment/tax sentence. Generated from the
 * same confirmed settings computeTotals charges; unconfirmed settings say
 * so plainly instead of quoting invented fees.
 */
export function fulfillmentPolicyText(settings: StoreSettings): string {
  if (!settings.storeRulesConfirmed || settings.taxRateBps === null) {
    return "Checkout is not available until the store owner confirms tax and pickup/delivery/shipping rules.";
  }
  const parts: string[] = [];
  if (settings.pickup.enabled) {
    parts.push(
      `Pickup is free at ${settings.pickup.location} (${settings.pickup.hours}).`,
    );
  }
  if (settings.delivery.enabled && settings.delivery.feeCents !== null) {
    parts.push(
      `Local delivery is ${dollars(settings.delivery.feeCents)} in ${settings.delivery.area}.`,
    );
  }
  if (settings.shipping.enabled && settings.shipping.feeCents !== null) {
    const threshold = settings.shipping.freeThresholdCents;
    parts.push(
      threshold !== null
        ? `Shipping is ${dollars(settings.shipping.feeCents)}, free on orders of ${dollars(threshold)} or more.`
        : `Shipping is ${dollars(settings.shipping.feeCents)}.`,
    );
  }
  if (settings.turnaround) parts.push(`Turnaround: ${settings.turnaround}.`);
  parts.push(
    `Tax is calculated at checkout (${(settings.taxRateBps / 100).toFixed(2).replace(/\.?0+$/, "")}% on the item subtotal).`,
  );
  return parts.join(" ");
}

/** Back-compat name; now settings-driven, never hard-coded. */
export function shippingPolicyText(settings: StoreSettings): string {
  return fulfillmentPolicyText(settings);
}

/**
 * Server totals from owner-confirmed settings. Tax applies to the item
 * subtotal (including any paid name add-on); the fulfillment fee is not
 * taxed. Throws with the plain-English blockers when checkout is not
 * allowed for the chosen method.
 */
export function computeTotals(
  lines: PricedLine[],
  settings: StoreSettings,
  method: FulfillmentMethod = defaultFulfillmentMethod(settings),
): OrderTotals {
  if (lines.length === 0) throw new Error("Order must contain at least one item");
  const blockers = checkoutBlockers(settings, method);
  if (blockers.length) throw new Error(blockers.join(" "));
  let subtotalCents = 0;
  for (const line of lines) {
    if (!Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 999) {
      throw new Error("Quantity must be a whole number between 1 and 999");
    }
    if (line.unitCents < 0) throw new Error("Unit price cannot be negative");
    subtotalCents += line.unitCents * line.quantity;
  }
  const fulfillmentCents = fulfillmentFeeCents(settings, method, subtotalCents);
  const taxRateBps = settings.taxRateBps ?? 0;
  const taxCents = Math.round((subtotalCents * taxRateBps) / 10_000);
  const discountCents = 0; // no client-supplied discounts, ever
  return {
    subtotalCents,
    fulfillmentCents,
    shippingCents: fulfillmentCents,
    taxCents,
    discountCents,
    totalCents: subtotalCents + fulfillmentCents + taxCents - discountCents,
    fulfillmentMethod: method,
    taxRateBps,
  };
}

/**
 * Normalize personalization from the structured field and/or the legacy
 * customizationData blob (ProductCustomizer sends designText etc.).
 * Selected-but-blank text is a validation error at pricing time.
 */
export function normalizePersonalization(input: {
  personalization?: { text?: string | null; nameAddOn?: boolean; selected?: boolean } | null;
  customizationData?: unknown;
}): PersonalizationSelection {
  const cd =
    input.customizationData && typeof input.customizationData === "object" && !Array.isArray(input.customizationData)
      ? (input.customizationData as Record<string, unknown>)
      : {};
  const nested =
    cd.personalization && typeof cd.personalization === "object"
      ? (cd.personalization as Record<string, unknown>)
      : {};
  const firstText = (...values: unknown[]): string | null => {
    for (const v of values) {
      if (typeof v === "string" && v.trim()) return v.trim().slice(0, 255);
    }
    return null;
  };
  const text = firstText(
    input.personalization?.text,
    nested.text,
    cd.personalizationText,
    cd.nameText,
    cd.name,
    cd.text,
    cd.designText,
  );
  const nameAddOn = Boolean(
    input.personalization?.nameAddOn ??
      nested.nameAddOn ??
      cd.nameAddOn ??
      cd.addName ??
      cd.paidNameAddOn,
  );
  const selected =
    input.personalization?.selected === true ||
    nested.selected === true ||
    cd.personalizationSelected === true ||
    cd.customizationSelected === true ||
    nameAddOn ||
    text !== null;
  return { text, nameAddOn, selected };
}

/**
 * Delivery-area check against the owner's free-text area. Owners should
 * list cities and/or ZIP codes (e.g. "Mobile, Saraland and ZIPs 36602,
 * 36695"): ZIPs in the text are enforced exactly; otherwise the delivery
 * city (or ZIP) must appear in the area text. Anything else is outside
 * the area — never silently accepted.
 */
export function deliveryAreaAllows(
  area: string,
  address: { city?: string | null; postalCode?: string | null },
): boolean {
  const zips: string[] = area.match(/\b\d{5}\b/g) ?? [];
  const postal = (address.postalCode ?? "").trim().slice(0, 5);
  if (zips.length) return postal !== "" && zips.includes(postal);
  const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const areaNorm = " " + norm(area) + " ";
  const city = norm(address.city ?? "");
  if (city && areaNorm.includes(" " + city + " ")) return true;
  if (postal && areaNorm.includes(" " + postal + " ")) return true;
  return false;
}

export interface CartQuoteItem {
  id: number;
  productId: number;
  variantId: number | null;
  quantity: number;
  priceAtTime: string | number;
}

export interface CartQuoteLine {
  cartItemId: number;
  productId: number;
  variantId: number | null;
  quantity: number;
  /** Product name from the catalog; null when the line couldn't be priced. */
  name: string | null;
  unitCents: number;
  lineCents: number;
  variantSnapshot: PricedLine["variantSnapshot"];
  personalization: PersonalizationSelection | null;
}

export interface CartQuote {
  lines: CartQuoteLine[];
  /** Server totals (same computeTotals the order uses); null if checkout is blocked or a line can't be priced. */
  totals: OrderTotals | null;
  fulfillmentMethod: FulfillmentMethod;
  /** Plain-English reasons checkout is blocked (empty when totals are present). */
  checkoutBlockers: string[];
  /** The only fulfillment/tax sentence the storefront shows. */
  shippingPolicy: string;
  fulfillmentPolicy: string;
  /** Shopper-safe reason the cart can't be priced right now. */
  issue: string | null;
}

/**
 * Read-only cart quote for the cart/checkout UI. Uses the server-priced
 * lines (index-aligned with items) so the client never re-implements
 * fees, tax or price policy. Unconfirmed store rules return no totals
 * plus the plain-English blockers.
 */
export function buildCartQuote(
  items: CartQuoteItem[],
  priced: PricedLine[] | null,
  opts: {
    settings: StoreSettings;
    fulfillmentMethod?: FulfillmentMethod;
    issue?: string | null;
    /** Catalog names by productId, used when a line can't be priced so the
     * cart still shows the real product name instead of "Product #id". */
    names?: ReadonlyMap<number, string>;
  },
): CartQuote {
  const method = opts.fulfillmentMethod ?? defaultFulfillmentMethod(opts.settings);
  const policy = fulfillmentPolicyText(opts.settings);
  const blockers = checkoutBlockers(opts.settings, method);
  if (items.length === 0) {
    return {
      lines: [], totals: null, fulfillmentMethod: method,
      checkoutBlockers: blockers, shippingPolicy: policy,
      fulfillmentPolicy: policy, issue: null,
    };
  }
  if (priced && priced.length !== items.length) throw new Error("Priced lines do not match cart items");
  const lines = items.map((it, i): CartQuoteLine => {
    const p = priced?.[i];
    const unitCents = p ? p.unitCents : toCents(it.priceAtTime);
    return {
      cartItemId: it.id,
      productId: it.productId,
      variantId: it.variantId ?? null,
      quantity: it.quantity,
      name: p ? p.name : (opts.names?.get(it.productId) ?? null),
      unitCents,
      lineCents: unitCents * it.quantity,
      variantSnapshot: p?.variantSnapshot ?? null,
      personalization: p?.personalization ?? null,
    };
  });
  if (!priced) {
    return {
      lines, totals: null, fulfillmentMethod: method, checkoutBlockers: blockers,
      shippingPolicy: policy, fulfillmentPolicy: policy,
      issue: opts.issue ?? "Some items can't be priced right now.",
    };
  }
  if (blockers.length) {
    return {
      lines, totals: null, fulfillmentMethod: method, checkoutBlockers: blockers,
      shippingPolicy: policy, fulfillmentPolicy: policy,
      issue: blockers.join(" "),
    };
  }
  return {
    lines, totals: computeTotals(priced, opts.settings, method),
    fulfillmentMethod: method, checkoutBlockers: [],
    shippingPolicy: policy, fulfillmentPolicy: policy, issue: null,
  };
}

/**
 * Stock overselling guard (Dec 31, 2026): a tracked variant with stock 0
 * — or less stock than the quantity ordered — is refused at pricing time,
 * before any order or Square checkout exists. Null stock means untracked /
 * made-to-order and passes; the owner sets a real count to arm the guard.
 */
export function assertVariantStock(input: {
  productName: string;
  variantName: string;
  stock: number | null | undefined;
  quantity: number;
}): void {
  if (input.stock === null || input.stock === undefined) return;
  if (input.stock <= 0) {
    throw new Error(`${input.productName} (${input.variantName}) is out of stock.`);
  }
  if (input.quantity > input.stock) {
    throw new Error(
      `${input.productName} (${input.variantName}) has only ${input.stock} in stock; ` +
      `reduce the quantity to ${input.stock} or less.`,
    );
  }
}

/** Ownership guard: throws unless the record belongs to the customer (or admin). */
export function assertOwnership(
  recordCustomerId: number | null | undefined,
  customerId: number,
  isAdmin = false
): void {
  if (!isAdmin && recordCustomerId !== customerId) {
    throw new Error("Unauthorized");
  }
}

export type PaymentMode = "demo" | "square";

/**
 * The complete Square configuration. Checkout without the webhook half can
 * take money that the app can never mark paid, so token+location alone is
 * NOT a usable Square setup.
 */
export const SQUARE_REQUIRED_ENV = [
  "SQUARE_ACCESS_TOKEN",
  "SQUARE_LOCATION_ID",
  "SQUARE_WEBHOOK_SIGNATURE_KEY",
  "SQUARE_WEBHOOK_NOTIFICATION_URL",
] as const;

function envPresent(env: NodeJS.ProcessEnv, name: string): boolean {
  return !!env[name]?.trim();
}

/**
 * Fail-closed Square env validation. An explicitly unconfigured demo mode
 * (PAYMENT_MODE unset/demo and every SQUARE_* value blank) is valid and
 * never charges. But PAYMENT_MODE=square, or ANY Square value present,
 * requires the complete required set — a half-configured Square must not
 * start and silently fall back. Problems name variables only, never values.
 */
export function validateSquareConfig(env: NodeJS.ProcessEnv = process.env): string[] {
  const problems: string[] = [];
  const mode = (env.PAYMENT_MODE ?? "").trim().toLowerCase();
  if (mode && mode !== "demo" && mode !== "square") {
    problems.push("PAYMENT_MODE must be demo or square");
  }

  // OAuth connect/import config (Lane D) is not payment config: Heather can
  // connect Square and import products before checkout credentials exist.
  const oauthConnectConfigured = !!env.SQUARE_OAUTH_CLIENT_ID?.trim();
  const anySquareConfig = Object.entries(env)
    .some(([name, value]) => name.startsWith("SQUARE_") &&
      !name.startsWith("SQUARE_OAUTH_") && name !== "SQUARE_TOKEN_ENCRYPTION_KEY" &&
      // Identity/expiry settings alone do not arm payments.
      name !== "SQUARE_MERCHANT_ID" && name !== "SQUARE_PAYMENT_LINK_TTL_HOURS" &&
      // SQUARE_ENVIRONMENT is shared: it only signals partial PAYMENT config
      // when OAuth connect is not the reason it is set.
      !(name === "SQUARE_ENVIRONMENT" && oauthConnectConfigured) &&
      !!value?.trim());
  if (mode === "square" || anySquareConfig) {
    const missing = SQUARE_REQUIRED_ENV.filter((name) => !envPresent(env, name));
    if (missing.length) {
      problems.push(
        "Square payments are partially configured; missing " + missing.join(", ") +
        ". Set the complete Square payment configuration or remove the Square payment values and use PAYMENT_MODE=demo."
      );
    }
  }

  const environment = (env.SQUARE_ENVIRONMENT ?? "").trim().toLowerCase();
  if (environment && environment !== "sandbox" && environment !== "production") {
    problems.push("SQUARE_ENVIRONMENT must be sandbox or production");
  }

  const notificationUrl = env.SQUARE_WEBHOOK_NOTIFICATION_URL?.trim();
  if (notificationUrl) {
    let valid = false;
    try {
      const url = new URL(notificationUrl);
      valid = url.protocol === "https:" &&
        url.pathname === "/api/webhooks/square" &&
        !/your[-_]?domain/i.test(url.hostname);
    } catch { valid = false; }
    if (!valid) {
      problems.push("SQUARE_WEBHOOK_NOTIFICATION_URL must be the exact https://<your-domain>/api/webhooks/square URL registered with Square");
    }
  }

  const redirectUrl = env.SQUARE_REDIRECT_URL?.trim();
  if (redirectUrl) {
    try { new URL(redirectUrl); }
    catch { problems.push("SQUARE_REDIRECT_URL must be a valid URL"); }
  }

  return problems;
}

/**
 * Demo unless PAYMENT_MODE=square AND the complete Square configuration is
 * present and valid. Demo orders are recorded server-priced and are NEVER
 * marked paid. Startup validation (validateSquareConfig) refuses to boot
 * half-configured; this resolver also fails closed if env changes at runtime.
 */
export function resolvePaymentMode(
  env: NodeJS.ProcessEnv = process.env,
  ownerKillSwitch = false,
): PaymentMode {
  // Phase 4 kill switch: env or owner setting instantly forces demo.
  if (ownerKillSwitch || /^(1|true|on|yes)$/i.test((env.PAYMENTS_KILL_SWITCH ?? "").trim()))
    return "demo";
  if ((env.PAYMENT_MODE ?? "").trim().toLowerCase() !== "square") return "demo";
  if (validateSquareConfig(env).length) return "demo";
  return "square";
}

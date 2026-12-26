/** Pure storefront/owner helpers (unit-tested). No money math: display cents
 * always come from the server; these only filter, validate and label. */

export type ShopProduct = {
  id: number; name: string; description?: string | null;
  category?: string | null; basePrice?: string | number | null;
  isCustomizable?: boolean | null; createdAt?: string | Date | null;
  imageUrl?: string | null; slug?: string;
};
export type SortKey = "newest" | "price-low" | "price-high" | "name";

const priceNum = (p: ShopProduct) => {
  const n = Number(p.basePrice ?? NaN);
  return Number.isFinite(n) ? n : Number.POSITIVE_INFINITY;
};

export function productCategories(products: ShopProduct[]): string[] {
  return Array.from(new Set(products.map((p) => p.category?.trim()).filter(Boolean) as string[]))
    .sort((a, b) => a.localeCompare(b));
}

export function filterSortProducts(
  products: ShopProduct[],
  opts: { search?: string; category?: string; customizableOnly?: boolean; sort?: SortKey },
): ShopProduct[] {
  const q = (opts.search ?? "").trim().toLowerCase();
  const out = products.filter((p) => {
    if (opts.category && p.category !== opts.category) return false;
    if (opts.customizableOnly && !p.isCustomizable) return false;
    if (!q) return true;
    return [p.name, p.description ?? "", p.category ?? ""].join(" ").toLowerCase().includes(q);
  });
  const sort = opts.sort ?? "newest";
  return [...out].sort((a, b) => {
    if (sort === "price-low") return priceNum(a) - priceNum(b) || a.id - b.id;
    if (sort === "price-high") return priceNum(b) - priceNum(a) || a.id - b.id;
    if (sort === "name") return a.name.localeCompare(b.name);
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta || b.id - a.id;
  });
}

/** A name is required when the shopper bought a name/personalization add-on
 * (variant says so) or the product is customizable and they opted in. */
export function nameRequired(opts: {
  isCustomizable?: boolean | null; variantName?: string | null; addName?: boolean;
}): boolean {
  if (opts.addName) return true;
  const v = (opts.variantName ?? "").toLowerCase();
  if (/\b(name|personal|monogram|custom text)\b/.test(v)) return true;
  return false;
}

export function validatePersonalization(opts: {
  isCustomizable?: boolean | null; variantName?: string | null;
  addName?: boolean; personalizationName?: string;
}): string | null {
  const name = (opts.personalizationName ?? "").trim();
  if (nameRequired(opts) && !name)
    return "Enter the name to put on it — you picked the name add-on, so we can't make it without the name.";
  if (name.length > 60) return "Keep the name to 60 characters or fewer.";
  return null;
}

export type FulfillmentKind = "pickup" | "delivery" | "shipping";
export type StoreStatusLike = {
  acceptingOrders?: boolean; message?: string; turnaround?: string | null;
  pickup?: { enabled: boolean; location: string | null; hours: string | null };
  delivery?: { enabled: boolean; area: string | null; feeCents: number | null };
  shipping?: { enabled: boolean; feeCents: number | null; freeThresholdCents: number | null };
  /** Backend contract (owner.storeStatus): authoritative options + blockers. */
  fulfillmentOptions?: Array<{
    method: FulfillmentKind; enabled: boolean; feeCents: number | null;
    location?: string | null; hours?: string | null; area?: string | null;
    freeThresholdCents?: number | null;
  }>;
  fulfillmentPolicy?: string;
  checkoutReady?: boolean;
  checkoutBlockers?: string[];
  personalization?: { nameAddOnFeeCents: number | null };
};
export type FulfillmentOption = {
  kind: FulfillmentKind; label: string; detail: string; feeCents: number | null;
};

/** Only options the owner actually turned on. No invented fees/areas. */
export function fulfillmentOptions(s: StoreStatusLike | null | undefined): FulfillmentOption[] {
  if (!s) return [];
  // Backend fulfillmentOptions[] wins when present (settings-driven fees).
  if (Array.isArray(s.fulfillmentOptions) && s.fulfillmentOptions.length) {
    const labels: Record<FulfillmentKind, string> = {
      pickup: "Pickup", delivery: "Local delivery", shipping: "Shipping",
    };
    return s.fulfillmentOptions.filter((o) => o.enabled).map((o) => ({
      kind: o.method,
      label: labels[o.method],
      detail: o.method === "pickup"
        ? [o.location, o.hours].filter(Boolean).join(" · ") || "Pickup details from the store"
        : o.method === "delivery"
          ? o.area ?? "Local delivery area set by the store"
          : o.freeThresholdCents != null
            ? "Free over the store's threshold (see total before you pay)"
            : "Shipped to your address",
      feeCents: o.feeCents,
    }));
  }
  const out: FulfillmentOption[] = [];
  if (s.pickup?.enabled) out.push({
    kind: "pickup", label: "Pickup",
    detail: [s.pickup.location, s.pickup.hours].filter(Boolean).join(" · ") || "Pickup details from the store",
    feeCents: 0,
  });
  if (s.delivery?.enabled) out.push({
    kind: "delivery", label: "Local delivery",
    detail: s.delivery.area ?? "Local delivery area set by the store",
    feeCents: s.delivery.feeCents,
  });
  if (s.shipping?.enabled) out.push({
    kind: "shipping", label: "Shipping",
    detail: s.shipping.freeThresholdCents != null
      ? "Free shipping threshold set by the store (see total before you pay)"
      : "Shipped to your address",
    feeCents: s.shipping.feeCents,
  });
  return out;
}

export function validateFulfillment(
  s: StoreStatusLike | null | undefined, chosen: FulfillmentKind | "",
): string | null {
  const opts = fulfillmentOptions(s);
  if (!opts.length) return null; // owner hasn't set rules; server policy copy governs
  if (!chosen) return "Choose pickup, local delivery, or shipping before you pay.";
  if (!opts.some((o) => o.kind === chosen)) return "That way of getting your order isn't offered right now. Pick another one.";
  return null;
}

export function validateContact(opts: { phone?: string; email?: string }): string | null {
  const phone = (opts.phone ?? "").trim();
  const email = (opts.email ?? "").trim();
  if (!phone && !email) return "Add a phone number or an email so we can reply to you.";
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "Enter a valid email, like name@example.com.";
  if (phone && phone.replace(/\D/g, "").length < 7) return "Enter a phone number we can reach you at.";
  return null;
}

/** Read the customization a shopper chose, wherever an older client put it. */
export function customizationSummary(data: unknown): string[] {
  if (!data || typeof data !== "object") return [];
  const d = data as Record<string, unknown>;
  const pick = (...keys: string[]) => {
    for (const k of keys) { const v = d[k]; if (typeof v === "string" && v.trim()) return v.trim(); }
    return null;
  };
  const out: string[] = [];
  const size = pick("size"); if (size) out.push("Size: " + size);
  const color = pick("color", "colour"); if (color) out.push("Color: " + color);
  const material = pick("material"); if (material) out.push("Material: " + material);
  const nested = d.personalization && typeof d.personalization === "object"
    ? (d.personalization as Record<string, unknown>) : {};
  const name = pick("personalizationName", "name", "customName", "text")
    ?? (typeof nested.text === "string" && nested.text.trim() ? nested.text.trim() : null);
  if (name) out.push("Name on it: " + name);
  const notes = pick("notes", "note", "instructions");
  if (notes) out.push("Notes: " + notes);
  const f = d.fulfillment;
  if (f && typeof f === "object") {
    const kind = (f as any).kind;
    if (typeof kind === "string" && kind) out.push("Get it by: " + kind);
  } else if (typeof f === "string" && f) out.push("Get it by: " + f);
  return out;
}

export function fulfillmentOf(data: unknown): string | null {
  const line = customizationSummary(data).find((l) => l.startsWith("Get it by: "));
  return line ? line.slice("Get it by: ".length) : null;
}

/** One plain-English next step for Heather's make-sheet. */
export function nextStep(status: string | null | undefined, paymentStatus?: string | null):
  { label: string; to: string } | null {
  if (status === "pending" && paymentStatus && !["paid", "partially_refunded"].includes(paymentStatus))
    return null; // not paid yet: no making step, UI says so
  switch (status) {
    case "pending": case "confirmed": return { label: "Start making", to: "processing" };
    case "processing": return { label: "Ready", to: "shipped" };
    case "shipped": return { label: "Completed", to: "delivered" };
    default: return null;
  }
}

export type OwnerSummaryLike = {
  state?: string; salesPaused?: boolean; newOrders?: number; moneyTodayCents?: number;
  needsAttention?: Array<{ kind: string; count: number; message: string }>;
  nextActions?: string[];
};
export function ownerHomeState(s: OwnerSummaryLike | null | undefined) {
  if (!s) return { headline: "Loading your store…", attention: [] as string[], canPause: false, canResume: false };
  const attention = (s.needsAttention ?? []).map((n) => n.message);
  return {
    headline: s.state === "live" && !s.salesPaused ? "Your store is open"
      : s.state === "paused" || s.salesPaused ? "Sales are paused"
      : "Your new store isn't published yet",
    attention,
    canPause: s.state === "live" && !s.salesPaused,
    canResume: s.state === "paused",
  };
}

/** Dollars-and-cents text the owner typed -> integer cents, or null. */
export function dollarsToCents(text: string): number | null {
  const m = /^\s*\$?(\d+)(?:\.(\d{1,2}))?\s*$/.exec(text);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + Number((m[2] ?? "0").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}

/** Backend personalization contract extracted from stored customizationData,
 * so cart lines re-send {text,nameAddOn,selected} to orders.create exactly. */
export function personalizationFromCustomization(data: unknown):
  { text?: string; nameAddOn?: boolean; selected?: boolean } | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  const d = data as Record<string, unknown>;
  const nested = d.personalization && typeof d.personalization === "object" && !Array.isArray(d.personalization)
    ? (d.personalization as Record<string, unknown>) : {};
  const text = [nested.text, d.personalizationName, d.personalizationText, d.name, d.designText]
    .find((v): v is string => typeof v === "string" && v.trim().length > 0)?.trim();
  const nameAddOn = nested.nameAddOn === true || d.nameAddOn === true || d.addName === true;
  const selected = nested.selected === true || nameAddOn || !!text;
  if (!selected) return undefined;
  return { ...(text ? { text } : {}), nameAddOn, selected: true };
}

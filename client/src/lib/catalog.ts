import { decimalToCents } from "@/components/legz/money";

export type CatalogProduct = {
  id: number;
  name: string;
  description?: string | null;
  category?: string | null;
  subcategory?: string | null;
  basePrice: string | number;
  isCustomizable?: boolean | null;
};

const FAITH = /\b(faith|church|christian|gospel|jesus|bible|ministry|worship)\b/i;
const PROFANITY = /\b(fuck|shit|bitch|asshole|damn|hell yeah|wtf)\b/i;

export function isFaithProduct(p: CatalogProduct): boolean {
  return FAITH.test([p.category, p.subcategory, p.name, p.description].filter(Boolean).join(" "));
}

export function isProfanityProduct(p: CatalogProduct): boolean {
  return PROFANITY.test([p.name, p.description, p.category].filter(Boolean).join(" "));
}

/** Faith galleries never include profanity designs. */
export function visibleInGallery(products: CatalogProduct[], gallery: "all" | "faith" | string): CatalogProduct[] {
  const faithView = gallery === "faith" || FAITH.test(gallery);
  return products.filter((p) => {
    if (faithView && isProfanityProduct(p)) return false;
    if (gallery === "all") return true;
    if (gallery === "faith") return isFaithProduct(p);
    const cat = (p.category ?? "").toLowerCase();
    const sub = (p.subcategory ?? "").toLowerCase();
    return cat === gallery.toLowerCase() || sub === gallery.toLowerCase();
  });
}

export function productPriceCents(p: CatalogProduct, modifier?: string | number | null): number | null {
  const base = decimalToCents(p.basePrice);
  if (base === null) return null;
  if (modifier === null || modifier === undefined || modifier === "") return base;
  const extra = decimalToCents(modifier);
  if (extra === null) return base;
  return base + extra;
}

export function uniqueSorted(values: Array<string | null | undefined>): string[] {
  return Array.from(new Set(values.map((v) => (v ?? "").trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
}

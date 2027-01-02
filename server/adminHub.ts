/** Pure admin-hub logic: alerts, invoice math, widget layout. No DB, no scraping. */
export const ADMIN_WIDGETS = ["alerts","sales","orders","invoices","inventory","suppliers","customers","messages"] as const;
export type AdminWidget = typeof ADMIN_WIDGETS[number];
export interface WidgetPref { id: AdminWidget; visible: boolean }
export function normalizeLayout(raw: unknown): WidgetPref[] {
  const seen = new Set<string>(); const out: WidgetPref[] = [];
  if (Array.isArray(raw)) for (const w of raw) {
    const id = (w as any)?.id;
    if (ADMIN_WIDGETS.includes(id) && !seen.has(id)) { seen.add(id); out.push({ id, visible: (w as any)?.visible !== false }); }
  }
  for (const id of ADMIN_WIDGETS) if (!seen.has(id)) out.push({ id, visible: true });
  return out;
}
export interface StockRow { productId:number; productName:string; variantId:number; variantName:string; stock:number|null; trackStock:boolean|null; threshold:number|null; supplierName?:string|null; supplierUrl?:string|null }
export function lowStockAlerts(rows: StockRow[]) {
  return rows.filter(r => r.trackStock && (r.stock ?? 0) <= (r.threshold ?? 5)).map(r => ({
    type:"low_stock", dedupeKey:`low_stock:${r.variantId}:${r.stock ?? 0}`,
    title:`Low stock: ${r.productName} (${r.variantName})`,
    body:`${r.stock ?? 0} left (alert at ${r.threshold ?? 5}).${r.supplierName ? ` Supplier: ${r.supplierName}.` : ""}`,
    relatedType:"product", relatedId:r.productId, supplierUrl:r.supplierUrl ?? null,
  }));
}
export interface SupplierRow { id:number; name:string; supplierName?:string|null; supplierUrl?:string|null; supplierCost?:string|null; supplierSalePrice?:string|null; supplierSaleEndsAt?:Date|string|null }
export function supplierSaleAlerts(rows: SupplierRow[], now = new Date()) {
  return rows.filter(r => {
    const cost = Number(r.supplierCost), sale = Number(r.supplierSalePrice);
    if (!(sale > 0) || !(cost > 0) || sale >= cost) return false;
    if (r.supplierSaleEndsAt && new Date(r.supplierSaleEndsAt) < now) return false;
    return true;
  }).map(r => ({
    type:"supplier_sale", dedupeKey:`supplier_sale:${r.id}:${r.supplierSalePrice}`,
    title:`Supplier sale: ${r.name}`,
    body:`${r.supplierName ?? "Supplier"} price $${Number(r.supplierSalePrice).toFixed(2)} (was $${Number(r.supplierCost).toFixed(2)})${r.supplierSaleEndsAt ? ` until ${new Date(r.supplierSaleEndsAt).toLocaleDateString()}` : ""}. Manual price-watch — verify at supplier.`,
    relatedType:"product", relatedId:r.id, supplierUrl:r.supplierUrl ?? null,
  }));
}
export function invoiceTotals(o:{subtotal:string;shippingCost:string;taxCost:string;discountAmount?:string|null;total:string;refundedCents?:number|null}) {
  const c=(v?:string|null)=>Math.round(Number(v??0)*100);
  return { subtotalCents:c(o.subtotal), shippingCents:c(o.shippingCost), taxCents:c(o.taxCost),
    discountCents:c(o.discountAmount), totalCents:c(o.total), refundedCents:o.refundedCents??0,
    balanceCents: Math.max(0, c(o.total)-(o.refundedCents??0)) };
}
export function isSafeSupplierUrl(u?:string|null){ if(!u) return true; try{return ["https:","http:"].includes(new URL(u).protocol)}catch{return false} }

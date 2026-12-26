import catalog from "./conew-catalog.json";
export interface ConewProduct { slug:string; name:string; category:string; basePrice:string; sizes:string[]; colors?:string[]; imageUrl:string; sku:string; description:string; }
export const CONEW_CATALOG = catalog as ConewProduct[];
/** Staging-preview shape matching products.list rows (negative ids = preview only, never purchasable). */
export const stagingCatalog = CONEW_CATALOG.map((p,i)=>({ id:-(i+1), slug:p.slug, name:p.name, description:p.description, category:p.category, basePrice:p.basePrice, imageUrl:p.imageUrl, isCustomizable:true, status:"active" as const, sizes:p.sizes, colors:p.colors ?? [] }));
export const stagingBySlug = (slug:string)=>stagingCatalog.find(p=>p.slug===slug);

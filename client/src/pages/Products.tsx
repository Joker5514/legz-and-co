import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Loader2, Search, ShoppingBag } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { BrandName } from "@/components/legz/BrandName";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { decimalToCents } from "@/components/legz/money";
import { filterSortProducts, productCategories, type SortKey } from "./storefront";
import { stagingCatalog } from "@shared/conewCatalog";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { turnaroundCopy } from "@/lib/shopFacts";

/** Shop: search + category/customizable filter + sort over the real catalog. */
export default function Products() {
  const [search, setSearch] = useState(() => new URLSearchParams(window.location.search).get("q") ?? "");
  const [category, setCategory] = useState("");
  const [customOnly, setCustomOnly] = useState(false);
  const [sort, setSort] = useState<SortKey>("newest");
  const query = trpc.products.list.useQuery({ limit: 100, offset: 0 }, { retry: false });
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  // Premium staging preview: real conew inventory, shown only until the
  // owner-approved live catalog is seeded/published. Preview items are
  // never purchasable (negative ids, no cart) — checkout stays fail-closed.
  const staging = !query.isLoading && (!query.data || query.data.length === 0);
  const products = useMemo(() => (staging ? stagingCatalog : query.data ?? []), [staging, query.data]);
  const shown = useMemo(
    () => filterSortProducts(products as any, { search, category, customizableOnly: customOnly, sort }),
    [products, search, category, customOnly, sort],
  );
  const categories = useMemo(() => productCategories(products as any), [products]);
  const clear = () => { setSearch(""); setCategory(""); setCustomOnly(false); setSort("newest"); };

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-8 sm:px-10">
        <header>
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.22em]" style={{ color: "var(--gold-400, #d4af37)" }}>Made to order · Theodore, Alabama</p>
          <h1 className="legz-h1 legz-gradient-text mt-2">Shop the collection</h1>
          <p className="legz-muted mt-2">
            Custom apparel, made to order.
            {" " + turnaroundCopy(status.data?.turnaround)}
          </p>
          <nav className="mt-3 flex flex-wrap gap-x-5 gap-y-1" aria-label="Shop information">
            <Link href="/shop" className="legz-link inline-flex min-h-11 items-center text-sm font-semibold">Shop home</Link>
            <Link href="/sourcing" className="legz-link inline-flex min-h-11 items-center text-sm font-semibold">Our sourcing</Link>
            <Link href="/about" className="legz-link inline-flex min-h-11 items-center text-sm font-semibold">Meet the owner</Link>
          </nav>
        </header>

        <form className="legz-card mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" role="search"
          aria-label="Search and filter products" onSubmit={(e) => e.preventDefault()}>
          <div className="legz-input">
            <label htmlFor="shop-search">Search</label>
            <div className="relative">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 legz-faint" aria-hidden="true" />
              <input id="shop-search" className="legz-field w-full" style={{ paddingLeft: 36 }}
                type="search" placeholder="Hoodie, faith, crewneck…" value={search}
                onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
            </div>
          </div>
          <div className="legz-input">
            <label htmlFor="shop-category">Category</label>
            <select id="shop-category" className="legz-field" value={category}
              onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div className="legz-input">
            <label htmlFor="shop-sort">Sort by</label>
            <select id="shop-sort" className="legz-field" value={sort}
              onChange={(e) => setSort(e.target.value as SortKey)}>
              <option value="newest">Newest</option>
              <option value="price-low">Price: low to high</option>
              <option value="price-high">Price: high to low</option>
              <option value="name">Name A–Z</option>
            </select>
          </div>
          <label className="flex items-center gap-3 min-h-11 self-end font-semibold">
            <input type="checkbox" className="h-5 w-5" checked={customOnly}
              onChange={(e) => setCustomOnly(e.target.checked)} />
            Can add a name
          </label>
        </form>

        {staging && (
          <p className="legz-card mt-6 text-sm" role="status">
            <strong>Staging preview.</strong> These are the real Legz &amp; Co. designs and prices,
            staged for owner approval — ordering opens at launch.
          </p>
        )}
        {query.isLoading ? (
          <div className="flex min-h-[30vh] items-center justify-center" role="status">
            <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="sr-only">Loading products…</span>
          </div>
        ) : shown.length === 0 ? (
          <div className="legz-card mt-6">
            <EmptyState icon={ShoppingBag}
              title={products.length === 0 ? "No products are showing yet" : "Nothing matches that search"}
              body={products.length === 0
                ? "The owner hasn't put products up yet. Check back soon, or ask us about a custom piece."
                : "Try a different word or clear the filters."}
              action={products.length > 0
                ? <button type="button" className="legz-btn legz-btn--primary" onClick={clear}>Clear search &amp; filters</button>
                : <Link href="/support" className="legz-btn legz-btn--primary">Ask about a custom piece</Link>} />
          </div>
        ) : (
          <>
            <p className="legz-muted mt-6" role="status">
              Showing {shown.length} of {products.length} product{products.length === 1 ? "" : "s"}
            </p>
            <ul className="grid grid-cols-1 gap-5 mt-4 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((p: any) => (
                <li key={p.id} className="legz-card legz-card--raised flex flex-col gap-3 overflow-hidden">
                  {p.imageUrl ? (
                    <img src={p.imageUrl} alt={p.name} className="w-full aspect-[4/5] object-contain bg-black/40 rounded-xl" style={{ border: "1px solid rgba(212,175,55,.35)" }} loading="lazy" />
                  ) : (
                    <div className="w-full h-52 rounded-xl flex items-center justify-center legz-muted"
                      style={{ background: "var(--ink-800)" }} aria-hidden="true"><BrandName /></div>
                  )}
                  <h2 className="legz-h3" style={{ fontSize: "1.25rem" }}>{p.name}</h2>
                  {p.description && <p className="legz-muted text-sm line-clamp-2">{p.description}</p>}
                  <p className="text-sm legz-muted">
                    {p.category ? p.category + " · " : ""}{p.isCustomizable ? "Can add a name" : "Ready-made design"}
                  </p>
                  <p className="text-2xl font-bold"><MoneyText cents={decimalToCents(p.basePrice)} fallback="Price at checkout" /></p>
                  <Link href={p.id < 0 ? "/products/preview-" + p.slug : "/products/" + p.id} className="legz-btn legz-btn--primary legz-btn--block mt-auto">
                    {p.id < 0 ? "View design" : "Choose size & options"}<span className="sr-only"> for {p.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </main>
      <StoreFooter />
    </div>
  );
}

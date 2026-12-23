import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Loader2, Search } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { MoneyText } from "@/components/legz/MoneyText";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { Reveal } from "@/components/legz/Reveal";
import { StoreLayout } from "@/components/legz/StoreLayout";
import { TeeStage } from "@/components/legz/TeeStage";
import { Tilt } from "@/components/legz/Tilt";
import { productPriceCents, uniqueSorted, visibleInGallery, type CatalogProduct } from "@/lib/catalog";

export default function Products() {
  const [searchTerm, setSearchTerm] = useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("q") ?? ""));
  const [sortBy, setSortBy] = useState("newest");
  const [gallery, setGallery] = useState("all");
  const list = trpc.products.list.useQuery({ limit: 100 }, { retry: false });

  const products = (list.data ?? []) as CatalogProduct[];
  const categories = uniqueSorted(products.map((p) => p.category));
  const faithCount = visibleInGallery(products, "faith").length;
  const categoryChips = categories.filter((c) => c.toLowerCase() !== "faith");

  const filtered = useMemo(() => {
    let rows = visibleInGallery(products, gallery);
    const q = searchTerm.trim().toLowerCase();
    if (q) rows = rows.filter((p) => (p.name + " " + (p.description ?? "") + " " + (p.category ?? "")).toLowerCase().includes(q));
    const copy = [...rows];
    if (sortBy === "price-low") copy.sort((a, b) => (productPriceCents(a) ?? 0) - (productPriceCents(b) ?? 0));
    else if (sortBy === "price-high") copy.sort((a, b) => (productPriceCents(b) ?? 0) - (productPriceCents(a) ?? 0));
    else if (sortBy === "name") copy.sort((a, b) => a.name.localeCompare(b.name));
    return copy;
  }, [products, gallery, searchTerm, sortBy]);

  return (
    <StoreLayout>
      <Reveal i={0} as="header" className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="legz-eyebrow">Shop</p>
          <h1 className="legz-h2 mt-2">Custom apparel</h1>
        </div>
        <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
          <label className="legz-input sm:w-72">
            <span className="sr-only">Search the catalogue</span>
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 legz-faint" aria-hidden="true" />
              <input className="legz-field pl-10" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Search tees, sweatshirts…" />
            </span>
          </label>
          <label className="legz-input">
            <span className="sr-only">Sort</span>
            <select className="legz-field" value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="newest">Sort: Newest</option>
              <option value="name">Sort: Name</option>
              <option value="price-low">Sort: Price, low to high</option>
              <option value="price-high">Sort: Price, high to low</option>
            </select>
          </label>
        </div>
      </Reveal>

      <div className="legz-chips mt-6" role="group" aria-label="Catalogue filters">
        <button type="button" className="legz-chip" aria-pressed={gallery === "all"} onClick={() => setGallery("all")}>All</button>
        {categoryChips.map((c) => (
          <button key={c} type="button" className="legz-chip" aria-pressed={gallery === c} onClick={() => setGallery(c)}>{c}</button>
        ))}
        {faithCount > 0 && (
          <button type="button" className="legz-chip" aria-pressed={gallery === "faith"} onClick={() => setGallery("faith")}>Faith</button>
        )}
      </div>

      {list.isLoading ? (
        <div className="flex min-h-[40vh] items-center justify-center" role="status">
          <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span className="sr-only">Loading the catalogue…</span>
        </div>
      ) : list.error ? (
        <div className="legz-card mt-8">
          <ErrorState title="We couldn't load the shop" body="Check your connection and try again." onRetry={() => void list.refetch()} retrying={list.isFetching} />
        </div>
      ) : filtered.length === 0 ? (
        <div className="legz-card mt-8">
          <EmptyState title="No pieces match" body="Clear the search, or send a custom request." action={<Link href="/contact" className="legz-btn legz-btn--secondary">Contact / order form</Link>} />
        </div>
      ) : (
        <ul className="mt-8 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {filtered.map((p, i) => (
            <li key={p.id}>
              <Reveal i={Math.min(i, 8)}>
                <Tilt max={4} className="flex flex-col gap-3">
                  <Link href={"/products/" + p.id}>
                    <TeeStage alt={p.name + " preview"} label={<span className="legz-badge">Mockup</span>} />
                  </Link>
                  <div>
                    <h2 className="font-semibold">{p.name}</h2>
                    <p className="text-sm legz-muted">{p.category || "Custom-printed"} · Buy online</p>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <MoneyText cents={productPriceCents(p)} className="text-lg font-bold" />
                    <Link href={"/products/" + p.id} className="legz-btn legz-btn--ghost legz-btn--sm">View</Link>
                  </div>
                </Tilt>
              </Reveal>
            </li>
          ))}
        </ul>
      )}

      <Reveal i={4} className="legz-card mt-10 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="legz-h3">Don't see it?</h2>
          <p className="legz-muted">Describe your idea and get a proof before you pay.</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/design-generator" className="legz-btn legz-btn--secondary">Design with AI</Link>
          <Link href="/contact" className="legz-btn legz-btn--ghost">Contact / order form</Link>
        </div>
      </Reveal>
    </StoreLayout>
  );
}

import { stagingCatalog } from "@shared/conewCatalog";
import { Link } from "wouter";
import { ArrowRight, CheckCircle2, Heart, Shirt, Sparkles, UserRound } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { LegzWordmark } from "@/components/legz/BrandName";
import { productCategories, type ShopProduct } from "./storefront";
import { MoneyText } from "@/components/legz/MoneyText";
import { decimalToCents } from "@/components/legz/money";
import { StoreFooter } from "@/components/legz/StoreFooter";

/** Legz gold for page headings (brand direction, Dec 25 2026). */
export const LEGZ_GOLD = "#d4af37";

const gold = { color: LEGZ_GOLD } as const;

const CATEGORY_CARDS = [
  {
    title: "Crewnecks",
    body: "Cozy made-to-order crewnecks, including the Faith Hope Love Crewneck — $18 in the current shop, with a personalized name available for +$5.",
    href: "/products?q=crewneck",
    cta: "Browse crewnecks",
  },
  {
    title: "Tees",
    body: "Short- and long-sleeve tees are available in the shop. Pick a design, then confirm size, color, and placement before it is made.",
    href: "/products?q=tee",
    cta: "Browse tees",
  },
  {
    title: "Add a name",
    body: "Personalization is the point. On pieces that can add a name, spelling and placement are confirmed with you before production.",
    href: "/products",
    cta: "Find a piece to personalize",
  },
  {
    title: "Custom designs",
    body: "Have an idea, a logo, or wording of your own? Start a custom design and get the details checked detail by detail.",
    href: "/design-studio",
    cta: "Start a custom design",
  },
] as const;

const PERSONALIZATION_STEPS = [
  "Choose your piece — garment, size, and color.",
  "Add the name or wording exactly as you want it spelled.",
  "We confirm spelling, size, color, and placement with you before production — no checkout-and-hope.",
] as const;

export type ShopLandingProps = {
  /** Live catalog, or undefined while it has not loaded. */
  products?: ShopProduct[];
  catalogState: "loading" | "ready" | "error";
};

/** Presentational shop landing (unit-tested). The default export feeds it
 * the real catalog; nothing here invents products, prices, or stock. */
export function ShopLanding({ products, catalogState }: ShopLandingProps) {
  const catalog = products ?? [];
  const categories = productCategories(catalog);
  return (
    <main className="mx-auto w-full max-w-[1080px] px-4 pb-16 pt-10 sm:px-10">
      <header className="max-w-[720px]">
        <p className="legz-eyebrow">Custom Apparel &amp; Design</p>
        <h1 className="legz-h1 mt-3" style={gold}>Shop <LegzWordmark /> &amp; Co.</h1>
        <p className="legz-muted mt-4 text-base leading-relaxed sm:text-lg">
          Made-to-order pieces with handmade care — from personalized crewnecks
          to custom designs confirmed detail by detail before production.
          Premium here does not mean impersonal. It means polished, personal,
          and done right.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link href="/products" className="legz-btn legz-btn--primary">
            Browse products <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
          <Link href="/sourcing" className="legz-btn legz-btn--secondary">
            Our sourcing standards
          </Link>
        </div>
      </header>

      <section aria-label="Catalog status" className="legz-card mt-10">
        {catalogState === "loading" ? (
          <p className="legz-muted" role="status">Loading the current catalog…</p>
        ) : catalogState === "error" ? (
          <>
            <h2 className="legz-h3" style={gold}>The catalog didn&rsquo;t load</h2>
            <p className="legz-muted mt-2 leading-relaxed">
              We couldn&rsquo;t check what&rsquo;s showing right now. Try the{" "}
              <Link href="/products" className="legz-link">products page</Link>, or{" "}
              <Link href="/support" className="legz-link">ask us about a custom piece</Link>.
            </p>
          </>
        ) : catalog.length === 0 ? (
          <>
            <h2 className="legz-h3" style={gold}>No products are showing online yet</h2>
            <p className="legz-muted mt-2 leading-relaxed">
              The owner hasn&rsquo;t put products up in this catalog yet, so
              there is nothing to buy here today — we won&rsquo;t dress that up
              with fake listings. In the current shop, the Faith Hope Love
              Crewneck is $18 and adding a personalized name is +$5, and
              short- and long-sleeve tees are available.{" "}
              <Link href="/support" className="legz-link">Ask about a custom piece</Link>{" "}
              and a real person will help you choose.
            </p>
          </>
        ) : (
          <>
            <h2 className="legz-h3" style={gold}>
              {catalog.length} product{catalog.length === 1 ? "" : "s"} in the shop now
            </h2>
            <p className="legz-muted mt-2 leading-relaxed">
              Every piece is made to order. Prices and options are shown on
              each product before you pay.
            </p>
            {categories.length > 0 && (
              <ul className="mt-4 flex flex-wrap gap-2" aria-label="Shop by category">
                {categories.map((c) => (
                  <li key={c}>
                    <Link
                      href={"/products?q=" + encodeURIComponent(c)}
                      className="legz-btn legz-btn--ghost legz-btn--sm"
                    >
                      {c}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href="/products" className="legz-btn legz-btn--primary mt-5">
              Shop all products <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </>
        )}
      </section>

      {catalog.some((p) => p.imageUrl) && (
        <section aria-labelledby="shop-featured" className="mt-12">
          <h2 id="shop-featured" className="legz-h2" style={gold}>Featured designs</h2>
          <p className="legz-muted mt-2">Real pieces from the current collection, staged premium. Ordering opens at launch.</p>
          <ul className="grid grid-cols-2 gap-4 mt-5 lg:grid-cols-3">
            {catalog.filter((p) => p.imageUrl).slice(0, 6).map((p) => (
              <li key={p.id} className="legz-card legz-card--raised overflow-hidden">
                <Link href={p.id < 0 && p.slug ? "/products/preview-" + p.slug : "/products/" + p.id}>
                  <img src={p.imageUrl ?? ""} alt={p.name} className="w-full aspect-[4/5] object-contain bg-black/40 rounded-xl" style={{ border: "1px solid rgba(212,175,55,.35)" }} loading="lazy" />
                  <span className="block mt-3 font-semibold">{p.name}</span>
                  <span className="block text-sm" style={gold}><MoneyText cents={decimalToCents(p.basePrice)} fallback="Price at launch" />{p.category ? " · " + p.category : ""}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="shop-categories" className="mt-12">
        <h2 id="shop-categories" className="legz-h2" style={gold}>Start with a category</h2>
        <ul className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          {CATEGORY_CARDS.map((card) => (
            <li key={card.title} className="legz-card flex flex-col gap-3">
              <h3 className="legz-h3" style={gold}>{card.title}</h3>
              <p className="legz-muted leading-relaxed">{card.body}</p>
              <Link href={card.href} className="legz-link mt-auto inline-flex min-h-11 items-center gap-1 font-semibold">
                {card.cta} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="shop-personalization" className="legz-card mt-12">
        <p className="legz-eyebrow">Personalization</p>
        <h2 id="shop-personalization" className="legz-h2 mt-2" style={gold}>
          A name spelled right, every time
        </h2>
        <p className="legz-muted mt-3 leading-relaxed">
          A custom piece can carry a family name, a church group, a school
          memory, or a celebration. A misspelled name or the wrong size is not
          a small mistake when the piece was made for a special moment — so the
          details are checked before production, not after.
        </p>
        <ol className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          {PERSONALIZATION_STEPS.map((step, i) => (
            <li key={step} className="flex gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" style={gold} aria-hidden="true" />
              <p className="leading-relaxed">
                <span className="sr-only">Step {i + 1}: </span>
                {step}
              </p>
            </li>
          ))}
        </ol>
        <p className="legz-muted mt-5 leading-relaxed">
          Current shop example: Faith Hope Love Crewneck $18, personalized
          name +$5. Final price for any piece is confirmed before you pay.
        </p>
      </section>

      <section aria-labelledby="shop-owner" className="mt-12 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="legz-card flex flex-col gap-3">
          <UserRound className="h-6 w-6" style={gold} aria-hidden="true" />
          <h2 id="shop-owner" className="legz-h3" style={gold}>Meet the owner</h2>
          <p className="legz-muted leading-relaxed">
            <LegzWordmark /> &amp; Co. is owner-led by founder Heather Lee, whose
            background spans more than ten years of customer service and
            detailed operations — plus hands-on trade work that demands
            accuracy and inspection. Customers are treated like people, not
            order numbers.
          </p>
          <Link href="/about" className="legz-link mt-auto inline-flex min-h-11 items-center gap-1 font-semibold">
            Meet Heather <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
        <div className="legz-card flex flex-col gap-3">
          <Heart className="h-6 w-6" style={gold} aria-hidden="true" />
          <h2 className="legz-h3" style={gold}>How we source &amp; check</h2>
          <p className="legz-muted leading-relaxed">
            No invented suppliers, materials, or certifications — just
            owner-led standards: confirm the details, inspect the finished
            work, and communicate honestly about timing.
          </p>
          <Link href="/sourcing" className="legz-link mt-auto inline-flex min-h-11 items-center gap-1 font-semibold">
            Read our sourcing standards <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section className="mt-12 text-center">
        <Sparkles className="mx-auto h-6 w-6" style={gold} aria-hidden="true" />
        <h2 className="legz-h2 mt-3" style={gold}>Ready when you are</h2>
        <p className="legz-muted mx-auto mt-2 max-w-[560px] leading-relaxed">
          Browse what&rsquo;s showing, or bring us an idea and we&rsquo;ll help
          you choose the right garment, size, color, and placement.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/products" className="legz-btn legz-btn--primary">
            <Shirt className="h-4 w-4" aria-hidden="true" /> Browse products
          </Link>
          <Link href="/support" className="legz-btn legz-btn--secondary">
            Ask about a custom piece
          </Link>
        </div>
      </section>
    </main>
  );
}

/** /shop landing/teaser. The shoppable catalog itself lives at /products. */
export default function Shop() {
  const query = trpc.products.list.useQuery({ limit: 100, offset: 0 }, { retry: false });
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <ShopLanding
        products={(query.data && query.data.length > 0 ? query.data : stagingCatalog) as ShopProduct[]}
        catalogState={query.isLoading ? "loading" : "ready"}
      />
      <StoreFooter />
    </div>
  );
}

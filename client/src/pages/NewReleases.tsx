import { Link } from "wouter";
import { Crown, Sparkles } from "lucide-react";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { LegzWordmark } from "@/components/legz/BrandName";
import { stagingCatalog } from "../../../shared/conewCatalog";
import { MoneyText } from "@/components/legz/MoneyText";
import { decimalToCents } from "@/components/legz/money";
import { useBrandLogo } from "@/components/legz/AppearanceProvider";

/**
 * /new-releases — Mosaic-style catalog front door for the newest drop:
 * the 39 New Year Tees (6 + 33) from the staging catalog, grouped into
 * collections with premium black/gold cards. Preview items link to the
 * staging product detail and are never purchasable; ordering opens at
 * launch after owner approval (checkout stays fail-closed).
 */
export const newReleases = stagingCatalog.filter((p) => p.category === "New Year Tees");

export const COLLECTIONS = [
  { id: "midnight-six", title: "The Midnight Six", blurb: "The first drop — clock struck twelve and nobody changed a thing.", items: newReleases.slice(0, 6) },
  { id: "southern-sass", title: "Southern Sass", blurb: "Sweet tea, zero patience, and a mouth that came with the territory.", items: newReleases.slice(6, 17) },
  { id: "glow-up", title: "Glow Up, Still No", blurb: "New glow, same boundaries — telling folks no in style.", items: newReleases.slice(17, 28) },
  { id: "same-old", title: "Same Old, Still Fine", blurb: "Confetti, glitter, and absolutely no new plan.", items: newReleases.slice(28, 39) },
] as const;

export default function NewReleases() {
  const logoSrc = useBrandLogo();
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main>
        <section className="premium-hero sparkle-field border-b border-gold/20">
          <div className="mx-auto max-w-[1280px] px-4 py-16 text-center sm:px-10 sm:py-24">
            <img src={logoSrc} alt="Legz & Co. — Custom Apparel & Design" className="mx-auto mb-8 h-32 w-auto max-w-full drop-shadow-[0_10px_40px_rgba(212,175,55,0.35)] sm:h-44" />
            <p className="legz-eyebrow">New Releases · 2027 Collection</p>
            <h1 className="legz-h1 legz-gradient-text mx-auto mt-4 max-w-3xl">
              Fresh off the press at <LegzWordmark /> &amp; Co.
            </h1>
            <p className="legz-muted mx-auto mt-5 max-w-2xl text-base leading-relaxed sm:text-lg">
              {newReleases.length} new made-to-order tees for the new year — same attitude, brand-new designs.
            </p>
            <div className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <a href="#midnight-six" className="legz-btn legz-btn--primary legz-btn--lg"><Sparkles className="h-4 w-4" aria-hidden="true" /> Shop the drop</a>
              <Link href="/products" className="legz-btn legz-btn--secondary legz-btn--lg">Full catalog</Link>
            </div>
            <div className="gold-rule mx-auto mt-14 max-w-md" aria-hidden="true" />
            <p className="mt-6 text-xs uppercase tracking-[0.25em] text-muted-foreground">
              Staging preview — ordering opens at launch
            </p>
          </div>
        </section>

        <div className="mx-auto max-w-[1280px] px-4 pb-16 sm:px-10">
          {COLLECTIONS.map((c) => (
            <section key={c.id} id={c.id} aria-labelledby={`${c.id}-title`} className="scroll-mt-24 py-12">
              <p className="legz-eyebrow text-center"><Crown className="mr-1 inline h-4 w-4" aria-hidden="true" /> Collection</p>
              <h2 id={`${c.id}-title`} className="legz-h2 mt-3 text-center">{c.title}</h2>
              <p className="legz-muted mx-auto mt-3 max-w-2xl text-center leading-relaxed">{c.blurb}</p>
              <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                {c.items.map((p) => (
                  <article key={p.slug} className="legz-card legz-card--raised flex flex-col overflow-hidden p-0">
                    <Link href={`/products/preview-${p.slug}`} aria-label={p.name}>
                      <img src={p.imageUrl} alt={p.name} loading="lazy" className="aspect-[4/3] w-full object-contain bg-black/40" />
                    </Link>
                    <div className="flex flex-1 flex-col p-5">
                      <h3 className="legz-display text-lg leading-snug">{p.name}</h3>
                      <p className="legz-muted mt-2 text-sm">{p.colors.join(", ")} · Sizes {p.sizes.join("–")}</p>
                      <p className="mt-3 text-xl font-semibold text-gold-gradient"><MoneyText cents={decimalToCents(p.basePrice)} fallback="Price at launch" /></p>
                      <Link href={`/products/preview-${p.slug}`} className="legz-btn legz-btn--primary legz-btn--block mt-4">View design</Link>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ))}

          <section className="premium-hero sparkle-field mt-6 rounded-2xl border border-gold/20 px-6 py-14 text-center">
            <h2 className="legz-h2">Want it your way?</h2>
            <p className="legz-muted mx-auto mt-3 max-w-xl leading-relaxed">Every piece is made to order and checked by hand. Start a custom design or meet the owner behind the shop.</p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <Link href="/custom-shirts" className="legz-btn legz-btn--primary legz-btn--lg">Custom shirts</Link>
              <Link href="/about" className="legz-btn legz-btn--secondary legz-btn--lg">Meet the Owner</Link>
            </div>
          </section>
        </div>
      </main>
      <StoreFooter />
    </div>
  );
}

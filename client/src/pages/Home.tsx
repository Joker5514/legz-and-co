import { Link } from "wouter";
import { Loader2 } from "lucide-react";
import { trpc } from "@/lib/trpc";
import { BRAND } from "@shared/brand";
import { MoneyText } from "@/components/legz/MoneyText";
import { Reveal } from "@/components/legz/Reveal";
import { StoreLayout } from "@/components/legz/StoreLayout";
import { TeeStage } from "@/components/legz/TeeStage";
import { Tilt } from "@/components/legz/Tilt";
import { TrustBar } from "@/components/legz/TrustBar";
import { productPriceCents } from "@/lib/catalog";

export default function Home() {
  const products = trpc.products.list.useQuery({ limit: 8 }, { retry: false });
  const reviews = trpc.ops.reviewsPublic.useQuery(undefined, { retry: false });
  const featured = products.data ?? [];
  const verified = reviews.data?.reviews ?? [];

  return (
    <StoreLayout>
      <Reveal i={0} as="section" className="grid items-center gap-10 lg:grid-cols-[1.05fr_.95fr] lg:min-h-[560px]">
        <div className="flex flex-col gap-5">
          <p className="legz-eyebrow">Custom apparel · Mobile, Alabama</p>
          <h1 className="legz-h1">
            Custom shirts,<br />
            <span className="legz-gradient-text">pressed like a crown.</span>
          </h1>
          <p className="legz-muted max-w-xl text-lg">
            Graphic tees, custom prints and one-of-one designs from {BRAND.name}. Describe it, approve the proof, wear it.
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <Link href="/products" className="legz-btn legz-btn--primary legz-btn--lg">Shop the collection</Link>
            <Link href="/design-generator" className="legz-link inline-flex min-h-11 items-center">or design your own with AI →</Link>
          </div>
          <TrustBar items={["Secure checkout via Square", "Verified reviews from delivered orders", "Card details never touch this site"]} />
        </div>
        <div className="relative hidden min-h-[420px] lg:block" aria-hidden="true">
          <TeeStage size="lg" interactive className="absolute right-24 top-0 w-[280px]" />
          <TeeStage size="lg" interactive className="absolute right-0 top-36 w-[240px]" />
          <img src={BRAND.logo} alt="" className="absolute bottom-0 left-0 h-28 w-28 rounded-2xl opacity-95" />
        </div>
        <div className="grid grid-cols-2 gap-3 lg:hidden">
          <TeeStage interactive alt="LEGZ & CO. garment preview" />
          <TeeStage interactive alt="LEGZ & CO. garment preview" />
        </div>
      </Reveal>

      <Reveal i={1} as="section" className="mt-14" aria-labelledby="feat-h">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h2 id="feat-h" className="legz-h2">Featured pieces</h2>
          <Link href="/products" className="legz-link inline-flex min-h-11 items-center">See all →</Link>
        </div>
        {products.isLoading ? (
          <div className="flex min-h-[20vh] items-center justify-center" role="status">
            <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            <span className="sr-only">Loading featured pieces…</span>
          </div>
        ) : products.error ? (
          <p className="legz-muted">The catalogue couldn't load. <button type="button" className="legz-link" onClick={() => void products.refetch()}>Try again</button></p>
        ) : featured.length === 0 ? (
          <p className="legz-muted">The catalogue is empty right now. You can still <Link href="/contact" className="legz-link">send an order request</Link>.</p>
        ) : (
          <ul className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {featured.map((p, i) => (
              <li key={p.id}>
                <Reveal i={i + 2}>
                  <Tilt max={4} className="flex flex-col gap-3">
                    <Link href={"/products/" + p.id} className="flex flex-col gap-3">
                      <TeeStage alt={p.name + " preview"} label={<span className="legz-badge">Mockup</span>} />
                      <span className="font-semibold">{p.name}</span>
                      {p.category && <span className="text-sm legz-muted">{p.category}</span>}
                    </Link>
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
      </Reveal>

      <Reveal i={3} as="section" className="legz-card mt-14" aria-labelledby="how-h">
        <h2 id="how-h" className="legz-h2 mb-6">How ordering works</h2>
        <ol className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <li>
            <p className="legz-eyebrow">01 · Online</p>
            <h3 className="legz-h3 mt-2">Shop and check out</h3>
            <p className="legz-muted text-sm mt-2">Pick a piece, choose size and colour, and pay on Square. Shipping and tax show in the cart before you pay.</p>
          </li>
          <li>
            <p className="legz-eyebrow">02 · Pickup</p>
            <h3 className="legz-h3 mt-2">Ask about pickup</h3>
            <p className="legz-muted text-sm mt-2">Online checkout currently ships. For pickup, send a request on the contact form with a phone number or email.</p>
          </li>
          <li>
            <p className="legz-eyebrow">03 · Delivery</p>
            <h3 className="legz-h3 mt-2">Ship to your address</h3>
            <p className="legz-muted text-sm mt-2">Enter the delivery address at checkout. Local delivery, if offered, is arranged through the contact form.</p>
          </li>
          <li>
            <p className="legz-eyebrow">04 · Text-to-order</p>
            <h3 className="legz-h3 mt-2">Send the idea</h3>
            <p className="legz-muted text-sm mt-2">Use the contact form with a phone or email so we can reply. Custom requests stay unpaid until you approve.</p>
          </li>
        </ol>
      </Reveal>

      <Reveal i={4} as="section" className="mt-14" aria-labelledby="rev-h">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
          <h2 id="rev-h" className="legz-h2">Verified reviews</h2>
          <Link href="/reviews" className="legz-link inline-flex min-h-11 items-center">All reviews →</Link>
        </div>
        {reviews.isLoading ? (
          <p className="legz-muted">Loading reviews…</p>
        ) : verified.length === 0 ? (
          <p className="legz-muted">No verified reviews yet. Only delivered orders can leave a review, and nothing is published without owner approval.</p>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {verified.slice(0, 4).map((r) => (
              <li key={r.id} className="legz-card">
                <p className="font-semibold" aria-label={r.rating + " out of 5 stars"}>{r.rating} / 5</p>
                {r.title && <p className="mt-1 font-semibold">{r.title}</p>}
                <p className="legz-muted mt-2">{r.body}</p>
                <p className="legz-faint mt-2 text-sm">{r.displayName} · Verified delivered order</p>
              </li>
            ))}
          </ul>
        )}
      </Reveal>
    </StoreLayout>
  );
}

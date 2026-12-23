import { Link } from "wouter";
import { StoreLayout } from "@/components/legz/StoreLayout";
import { Reveal } from "@/components/legz/Reveal";

const SECTIONS = [
  { id: "returns", title: "Returns" },
  { id: "shipping", title: "Shipping" },
  { id: "privacy", title: "Privacy" },
  { id: "terms", title: "Terms" },
  { id: "care", title: "Care" },
  { id: "size", title: "Size & fit" },
];

/**
 * Policy pages. Only facts the store already stands behind are shown.
 * Owner-written legal copy is omitted until it exists.
 *
 * TODO(owner): returns policy, privacy policy, terms, care instructions, size chart.
 */
export default function Policies() {
  return (
    <StoreLayout>
      <Reveal i={0} as="header">
        <p className="legz-eyebrow">Policies</p>
        <h1 className="legz-h2 mt-2">Store policies</h1>
        <p className="legz-muted mt-3 max-w-2xl">These pages list only what is already true for checkout. Anything the owner still has to write is left off this page.</p>
      </Reveal>
      <nav aria-label="Policy sections" className="legz-chips mt-6">
        {SECTIONS.map((s) => (
          <a key={s.id} href={"#" + s.id} className="legz-chip">{s.title}</a>
        ))}
      </nav>

      <div className="mt-8 flex flex-col gap-5">
        <Reveal i={1} as="section" className="legz-card" aria-labelledby="returns">
          <h2 id="returns" className="legz-h3">Returns</h2>
          <p className="legz-muted mt-3">A returns policy has not been published yet. For a return question, use the <Link href="/contact" className="legz-link">contact form</Link> and include a phone number or email.</p>
        </Reveal>
        <Reveal i={2} as="section" className="legz-card" aria-labelledby="shipping">
          <h2 id="shipping" className="legz-h3">Shipping</h2>
          <p className="legz-muted mt-3">Shipping and tax are calculated on the server and shown in the cart before checkout. The cart total states shipping and tax as separate lines. Pickup and local delivery are not offered in online checkout yet.</p>
        </Reveal>
        <Reveal i={3} as="section" className="legz-card" aria-labelledby="privacy">
          <h2 id="privacy" className="legz-h3">Privacy</h2>
          <p className="legz-muted mt-3">Card details are entered on Square, not on this site. A full privacy policy has not been published yet.</p>
        </Reveal>
        <Reveal i={4} as="section" className="legz-card" aria-labelledby="terms">
          <h2 id="terms" className="legz-h3">Terms</h2>
          <p className="legz-muted mt-3">Terms of sale have not been published yet. Orders are priced on the server; the amount charged is the cart total.</p>
        </Reveal>
        <Reveal i={5} as="section" className="legz-card" aria-labelledby="care">
          <h2 id="care" className="legz-h3">Care</h2>
          <p className="legz-muted mt-3">Care instructions have not been published yet. If a piece lists a material on its product page, that is the only fabric detail currently available.</p>
        </Reveal>
        <Reveal i={6} as="section" className="legz-card" aria-labelledby="size">
          <h2 id="size" className="legz-h3">Size &amp; fit</h2>
          <p className="legz-muted mt-3">A size chart has not been published yet. Available sizes for a piece are the sizes listed on that product page.</p>
        </Reveal>
      </div>
    </StoreLayout>
  );
}

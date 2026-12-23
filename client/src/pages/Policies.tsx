import { StoreLayout } from "@/components/legz/StoreLayout";
import { Reveal } from "@/components/legz/Reveal";

/**
 * Shopper policy page. Unpublished owner copy is omitted.
 *
 * TODO(owner): returns policy, privacy policy, terms, care instructions, size chart.
 */
export default function Policies() {
  return (
    <StoreLayout>
      <Reveal i={0} as="header">
        <p className="legz-eyebrow">Policies</p>
        <h1 className="legz-h2 mt-2">Store policies</h1>
      </Reveal>

      <div className="mt-8 flex flex-col gap-5">
        <Reveal i={1} as="section" className="legz-card" aria-labelledby="shipping">
          <h2 id="shipping" className="legz-h3">Shipping</h2>
          <p className="legz-muted mt-3">Shipping and tax are calculated on the server and shown in the cart before checkout. The cart total lists shipping and tax as separate lines.</p>
        </Reveal>
        <Reveal i={2} as="section" className="legz-card" aria-labelledby="payment">
          <h2 id="payment" className="legz-h3">Payment</h2>
          <p className="legz-muted mt-3">Card details are entered on Square, not on this site. The amount charged is the cart total.</p>
        </Reveal>
      </div>
    </StoreLayout>
  );
}

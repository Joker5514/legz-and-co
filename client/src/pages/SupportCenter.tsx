import { LegzWordmark } from "@/components/legz/BrandName";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { ContactForm } from "@/components/legz/ContactForm";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { MoneyText } from "@/components/legz/MoneyText";
import { fulfillmentOptions } from "./storefront";
import { turnaroundCopy } from "@/lib/shopFacts";
import { StoreFooter } from "@/components/legz/StoreFooter";

/**
 * /support hub (distinct /help, /faq, /contact, /policies live alongside).
 * Every store fact (contact, pickup,
 * delivery, shipping, turnaround, policies) comes from owner.storeStatus —
 * unset facts are said plainly, never invented. The contact form posts to
 * the public support.contact endpoint (name + phone-or-email + message +
 * optional order number, no account needed) and shows the real
 * ticketNumber / alertStatus it returns.
 */
export default function SupportCenter() {
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const s = status.data;
  const options = fulfillmentOptions(s as any);
  const faq: Array<[string, React.ReactNode]> = [
    ["How long does my order take?",
      <>{turnaroundCopy(s?.turnaround)} If timing matters for a gift or event, message us before ordering so we can confirm.</>],
    ["How do I get my order?",
      options.length ? (
        <ul className="list-disc pl-5">
          {options.map((o) => (
            <li key={o.kind}><strong>{o.label}</strong> — {o.detail}
              {o.feeCents !== null && <> · {o.feeCents === 0 ? "Free" : <MoneyText cents={o.feeCents} />}</>}</li>
          ))}
        </ul>
      ) : "Pickup, delivery and shipping choices are shown at checkout before you pay."],
    ["Can I put a name on it?",
      "Yes on customizable products — tick “Add a name to it” on the product page and type the name exactly how it should read. If you paid for a name add-on, the name is required before it can go in your cart."],
    ["How do I check my order?",
      <>Use <Link href="/track" className="legz-link inline-flex min-h-11 items-center">Track your order</Link> with your order number and the email or phone from checkout — no account needed. Signed in? <Link href="/orders" className="legz-link inline-flex min-h-11 items-center">My orders</Link> shows the same status.</>],
    ["What if something's wrong with my order?",
      s?.policies?.refund ? s.policies.refund
        : "Contact us below with your order number and a photo of the problem. The store hasn't posted a written refund policy yet, so we'll handle it with you directly."],
  ];

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-8 sm:px-10">
        <h1 className="legz-h1">Support from <LegzWordmark /> &amp; Co.</h1>
        <nav aria-label="Help pages" className="mt-6 flex flex-wrap gap-2">
          {[["/help", "Help"], ["/faq", "FAQ"], ["/contact", "Contact"], ["/policies", "Policies"]].map(([href, label]) => (
            <Link key={href} href={href} className="legz-btn legz-btn--ghost legz-btn--sm min-h-11">{label}</Link>
          ))}
          <span aria-current="page" className="legz-btn legz-btn--primary legz-btn--sm min-h-11">Support</span>
        </nav>

        <section className="legz-card mt-6" aria-labelledby="contact-h">
          <h2 id="contact-h" className="legz-h3">Talk to the store</h2>
          {status.isLoading ? <p className="legz-muted mt-2" aria-busy="true">Loading store contact…</p>
            : s?.contactPhone || s?.contactEmail ? (
              <div className="flex flex-wrap gap-3 mt-3">
                {s.contactPhone && <a className="legz-btn legz-btn--primary" href={"tel:" + s.contactPhone}>Call {s.contactPhone}</a>}
                {s.contactEmail && <a className="legz-btn legz-btn--secondary" href={"mailto:" + s.contactEmail}>Email {s.contactEmail}</a>}
              </div>
            ) : (
              <p className="legz-muted mt-2">The store hasn't posted a phone or email yet. Use the form below and leave your phone or email so we can reply.</p>
            )}
        </section>

        <section className="legz-card mt-6" aria-labelledby="faq-h">
          <h2 id="faq-h" className="legz-h3">Common questions</h2>
          <div className="mt-3 space-y-4">
            {faq.map(([q, a]) => (
              <div key={q}>
                <h3 className="font-semibold">{q}</h3>
                <div className="legz-muted mt-1">{a}</div>
              </div>
            ))}
          </div>
        </section>

        {(s?.policies?.privacy || s?.policies?.terms || s?.policies?.refund) && (
          <section className="legz-card mt-6" aria-labelledby="pol-h">
            <h2 id="pol-h" className="legz-h3">Store policies</h2>
            {s.policies.refund && <><h3 className="font-semibold mt-3">Refunds &amp; remakes</h3><p className="legz-muted whitespace-pre-wrap">{s.policies.refund}</p></>}
            {s.policies.privacy && <><h3 className="font-semibold mt-3">Privacy</h3><p className="legz-muted whitespace-pre-wrap">{s.policies.privacy}</p></>}
            {s.policies.terms && <><h3 className="font-semibold mt-3">Terms</h3><p className="legz-muted whitespace-pre-wrap">{s.policies.terms}</p></>}
          </section>
        )}

        <div className="mt-6"><ContactForm idPrefix="sup" /></div>
      </main>
      <StoreFooter />
    </div>
  );
}

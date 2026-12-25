import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { ContactForm } from "@/components/legz/ContactForm";
import { HelpShell, LegzGold, SHOP } from "./helpShared";

/**
 * /contact — message the shop. The form posts to the real support.contact
 * endpoint and shows the ticket it returns. A phone/email button only appears
 * if the owner has posted one in store settings; no personal contact details
 * are hardcoded here.
 */
export default function Contact() {
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const s = status.data;

  return (
    <HelpShell
      eyebrow="Contact"
      title={<>Talk to <LegzGold /> &amp; Co.</>}
      intro={`Questions about an order, a custom idea, sizing, or timing? Send a message below and the shop in ${SHOP.town} will reply to the phone or email you leave.`}
    >
      <section className="legz-card mt-6" aria-labelledby="before-h">
        <h2 id="before-h" className="legz-h3">Before you write</h2>
        <ul className="legz-muted mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">
          <li>About an order? Include your order number — or check it first on <Link href="/track" className="legz-link">Track your order</Link>.</li>
          <li>Custom idea? Describe the design, wording, garment, size, and colors. Details and price are confirmed with you before anything is made.</li>
          <li>Need it by a date? Say the date. Pieces are made to order in 2–3 business days after payment, and $20 rush is sometimes available — message us to confirm.</li>
          <li>Something wrong? Include a photo of the problem so we can see exactly what happened.</li>
        </ul>
        {s?.contactPhone || s?.contactEmail ? (
          <div className="mt-4 flex flex-wrap gap-3">
            {s.contactPhone && <a className="legz-btn legz-btn--primary min-h-11" href={"tel:" + s.contactPhone}>Call {s.contactPhone}</a>}
            {s.contactEmail && <a className="legz-btn legz-btn--secondary min-h-11 break-all" href={"mailto:" + s.contactEmail}>Email {s.contactEmail}</a>}
          </div>
        ) : (
          <p className="legz-faint mt-4 text-sm">The message form below is the fastest way to reach the shop — leave your phone or email so we can reply.</p>
        )}
      </section>

      <div className="mt-6">
        <ContactForm idPrefix="contact" heading="Send the shop a message" />
      </div>

      <p className="legz-muted mt-6 text-sm">
        Looking for quick answers first? See the <Link href="/faq" className="legz-link">FAQ</Link> or{" "}
        <Link href="/policies" className="legz-link">shop policies</Link>.
      </p>
    </HelpShell>
  );
}

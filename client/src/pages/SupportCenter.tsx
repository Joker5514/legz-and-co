import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { MoneyText } from "@/components/legz/MoneyText";
import { fulfillmentOptions, validateContact } from "./storefront";

/**
 * Help / contact / FAQ / policies. Every store fact (contact, pickup,
 * delivery, shipping, turnaround, policies) comes from owner.storeStatus —
 * unset facts are said plainly, never invented. The contact form posts to
 * the public support.contact endpoint (name + phone-or-email + message +
 * optional order number, no account needed) and shows the real
 * ticketNumber / alertStatus it returns.
 */
export default function SupportCenter() {
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const contact = trpc.support.contact.useMutation();
  const [form, setForm] = useState({ name: "", phone: "", email: "", subject: "", message: "", orderNumber: "" });
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ ticketNumber: string; alertStatus: string; message: string } | null>(null);
  const s = status.data;
  const options = fulfillmentOptions(s as any);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { setError("Enter your name so we know who we're replying to."); document.getElementById("sup-name")?.focus(); return; }
    const contactErr = validateContact(form);
    if (contactErr) { setError(contactErr); document.getElementById("sup-phone")?.focus(); return; }
    if (form.message.trim().length < 10) {
      setError("Add a message of at least 10 characters so we can help.");
      return;
    }
    setError(null);
    try {
      const result = await contact.mutateAsync({
        name: form.name.trim(),
        email: form.email.trim() || undefined,
        phone: form.phone.trim() || undefined,
        subject: form.subject.trim() ? form.subject.trim().slice(0, 255) : undefined,
        message: form.message.trim(),
        orderNumber: form.orderNumber.trim() || undefined,
      });
      setSent(result);
      toast.success("Message sent — ticket " + result.ticketNumber + ".");
      setForm({ name: "", phone: "", email: "", subject: "", message: "", orderNumber: "" });
    } catch (err: any) {
      toast.error(err?.message
        ? err.message + " Your message is still here — try again, or contact us directly above."
        : "Couldn't send that. Your message is still here — try again, or contact us directly above.");
    }
  };

  const faq: Array<[string, React.ReactNode]> = [
    ["How long does my order take?",
      s?.turnaround ? <>Turnaround set by the store: {s.turnaround}.</>
        : "The store hasn't posted a turnaround time yet — ask us below before you order if timing matters."],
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
      <>Use <Link href="/track" className="legz-link">Track your order</Link> with your order number and the email or phone from checkout — no account needed. Signed in? <Link href="/orders" className="legz-link">My orders</Link> shows the same status.</>],
    ["What if something's wrong with my order?",
      s?.policies?.refund ? s.policies.refund
        : "Contact us below with your order number and a photo of the problem. The store hasn't posted a written refund policy yet, so we'll handle it with you directly."],
  ];

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-8 sm:px-10">
        <h1 className="legz-h1 legz-gradient-text">Help &amp; contact</h1>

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

        <form className="legz-card mt-6 flex flex-col gap-4" onSubmit={submit} noValidate aria-labelledby="form-h">
          <h2 id="form-h" className="legz-h3">Send us a message</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="legz-input">
              <label htmlFor="sup-name">Your name</label>
              <input id="sup-name" className="legz-field" value={form.name} onChange={set("name")} autoComplete="name" maxLength={255} />
            </div>
            <div className="legz-input">
              <label htmlFor="sup-subject">Subject</label>
              <input id="sup-subject" className="legz-field" value={form.subject} onChange={set("subject")} maxLength={255}
                placeholder="e.g. Question about order #123" />
            </div>
            <div className="legz-input">
              <label htmlFor="sup-phone">Phone</label>
              <input id="sup-phone" className="legz-field" type="tel" inputMode="tel" autoComplete="tel"
                value={form.phone} onChange={set("phone")} maxLength={32}
                aria-describedby="sup-contact-help" />
            </div>
            <div className="legz-input">
              <label htmlFor="sup-email">Email</label>
              <input id="sup-email" className="legz-field" type="email" inputMode="email" autoComplete="email"
                value={form.email} onChange={set("email")} maxLength={320}
                aria-describedby="sup-contact-help" />
            </div>
          </div>
          <div className="legz-input">
            <label htmlFor="sup-order">Order number <span className="legz-faint font-normal">(optional, if it's about an order)</span></label>
            <input id="sup-order" className="legz-field" value={form.orderNumber} onChange={set("orderNumber")} maxLength={50} autoComplete="off" />
          </div>
          <p id="sup-contact-help" className="text-sm legz-faint">Phone or email is required — that's how we reply. Both is best.</p>
          <div className="legz-input">
            <label htmlFor="sup-message">Message</label>
            <textarea id="sup-message" className="legz-field" rows={5} value={form.message}
              onChange={set("message")} maxLength={5000}
              placeholder="Include your order number if it's about an order." />
          </div>
          {error && <p className="legz-err" role="alert">{error}</p>}
          {sent && (
            <div className="legz-option" role="status">
              <span>
                <strong>Message saved — ticket {sent.ticketNumber}.</strong> {sent.message}
                {sent.alertStatus === "not_configured" &&
                  " The store's instant alerts aren't switched on yet, so a reply may take longer than usual."}
              </span>
            </div>
          )}
          <button type="submit" className="legz-btn legz-btn--primary legz-btn--lg min-h-11"
            disabled={contact.isPending} aria-busy={contact.isPending || undefined}>
            {contact.isPending ? "Sending…" : "Send message"}
          </button>
        </form>
      </main>
    </div>
  );
}

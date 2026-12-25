import { useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { validateContact } from "@/pages/storefront";

/**
 * Public contact form, shared by /contact and /support. Posts to the real
 * support.contact endpoint (name + phone-or-email + message + optional order
 * number, no account needed) and shows the actual ticketNumber / alertStatus
 * it returns — never a fabricated success. On failure the typed message stays
 * in the form so nothing is lost.
 */
export function ContactForm({ idPrefix = "sup", heading = "Send us a message" }: { idPrefix?: string; heading?: string }) {
  const contact = trpc.support.contact.useMutation();
  const [form, setForm] = useState({ name: "", phone: "", email: "", subject: "", message: "", orderNumber: "" });
  const [error, setError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [sent, setSent] = useState<{ ticketNumber: string; alertStatus: string; message: string } | null>(null);
  const id = (k: string) => `${idPrefix}-${k}`;
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { setError("Enter your name so we know who we're replying to."); document.getElementById(id("name"))?.focus(); return; }
    const contactErr = validateContact(form);
    if (contactErr) { setError(contactErr); document.getElementById(id("phone"))?.focus(); return; }
    if (form.message.trim().length < 10) {
      setError("Add a message of at least 10 characters so we can help.");
      document.getElementById(id("message"))?.focus();
      return;
    }
    setError(null);
    setSendError(null);
    setSent(null);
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
      // Inline, persistent error (Grok Mosaic reconcile): a toast alone can be
      // missed, and the shopper must never think a failed send went through.
      const msg = err?.message
        ? `Not sent. ${err.message} Your message is still here — try again in a moment.`
        : "Not sent. This page couldn't send your message just now. Your message is still here — try again in a moment.";
      setSendError(msg);
      toast.error(msg);
    }
  };

  return (
    <form className="legz-card flex flex-col gap-4" onSubmit={submit} noValidate aria-labelledby={id("form-h")}>
      <h2 id={id("form-h")} className="legz-h3">{heading}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="legz-input min-w-0">
          <label htmlFor={id("name")}>Your name</label>
          <input id={id("name")} className="legz-field" value={form.name} onChange={set("name")} autoComplete="name" maxLength={255} />
        </div>
        <div className="legz-input min-w-0">
          <label htmlFor={id("subject")}>Subject</label>
          <input id={id("subject")} className="legz-field" value={form.subject} onChange={set("subject")} maxLength={255}
            placeholder="e.g. Question about my order" />
        </div>
        <div className="legz-input min-w-0">
          <label htmlFor={id("phone")}>Phone</label>
          <input id={id("phone")} className="legz-field" type="tel" inputMode="tel" autoComplete="tel"
            value={form.phone} onChange={set("phone")} maxLength={32}
            aria-describedby={id("contact-help")} />
        </div>
        <div className="legz-input min-w-0">
          <label htmlFor={id("email")}>Email</label>
          <input id={id("email")} className="legz-field" type="email" inputMode="email" autoComplete="email"
            value={form.email} onChange={set("email")} maxLength={320}
            aria-describedby={id("contact-help")} />
        </div>
      </div>
      <div className="legz-input min-w-0">
        <label htmlFor={id("order")}>Order number <span className="legz-faint font-normal">(optional, if it's about an order)</span></label>
        <input id={id("order")} className="legz-field" value={form.orderNumber} onChange={set("orderNumber")} maxLength={50} autoComplete="off" />
      </div>
      <p id={id("contact-help")} className="text-sm legz-faint">Phone or email is required — that's how we reply. Both is best.</p>
      <div className="legz-input min-w-0">
        <label htmlFor={id("message")}>Message</label>
        <textarea id={id("message")} className="legz-field" rows={5} value={form.message}
          onChange={set("message")} maxLength={5000}
          placeholder="Include your order number if it's about an order." />
      </div>
      {error && <p className="legz-err" role="alert">{error}</p>}
      {sendError && <p className="legz-err" role="alert">{sendError}</p>}
      {sent && (
        <div className="legz-option" role="status">
          <span>
            <strong>Message saved — ticket {sent.ticketNumber}.</strong> {sent.message}
            {sent.alertStatus === "not_configured" &&
              " The store's instant alerts aren't switched on yet, so a reply may take longer than usual."}
          </span>
        </div>
      )}
      <button type="submit" className="legz-btn legz-btn--primary legz-btn--lg min-h-11 w-full sm:w-auto"
        disabled={contact.isPending} aria-busy={contact.isPending || undefined}>
        {contact.isPending ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}

export default ContactForm;

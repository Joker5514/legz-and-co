import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { StoreLayout } from "@/components/legz/StoreLayout";
import { Reveal } from "@/components/legz/Reveal";
import { EMPTY_CONTACT, validateContact, type ContactForm } from "./contactValidation";

function sessionId() {
  const existing = sessionStorage.getItem("legz-chat-session");
  if (existing) return existing;
  const id = "web-" + Math.random().toString(36).slice(2) + "-" + Date.now();
  sessionStorage.setItem("legz-chat-session", id);
  return id;
}

/**
 * Contact / order form. Phone or email is required. Layout and validation
 * are the same on desktop and mobile.
 *
 * Uses the public ops.chat procedure. There is no dedicated public contact
 * procedure with a phone field.
 * TODO: public contact.submit({ name, email?, phone?, message })
 */
export default function Contact() {
  const [form, setForm] = useState<ContactForm>(EMPTY_CONTACT);
  const [touched, setTouched] = useState(false);
  const [reply, setReply] = useState<string | null>(null);
  const errors = useMemo(() => validateContact(form), [form]);
  const chat = trpc.ops.chat.useMutation();

  const set = (key: keyof ContactForm, value: string) => setForm((f) => ({ ...f, [key]: value }));

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length) return;
    const bits = [
      "Contact form from " + form.name.trim(),
      form.email.trim() ? "Email: " + form.email.trim() : null,
      form.phone.trim() ? "Phone: " + form.phone.trim() : null,
      form.message.trim(),
    ].filter(Boolean);
    try {
      const result = await chat.mutateAsync({
        sessionId: sessionId(),
        message: bits.join("\n").slice(0, 1000),
        email: form.email.trim() || undefined,
      });
      setReply(result.reply);
      toast.success("Message sent");
    } catch {
      toast.error("Couldn't send that message. Try again.");
    }
  };

  const show = (key: keyof ContactForm | "reply") => (touched ? errors[key] : undefined);

  return (
    <StoreLayout>
      <Reveal i={0} as="header">
        <p className="legz-eyebrow">Contact</p>
        <h1 className="legz-h2 mt-2">Order request or question</h1>
        <p className="legz-muted mt-3 max-w-2xl">Include a phone number or an email so we can reply. This form is the same on a phone and a computer.</p>
      </Reveal>
      <Reveal i={1} as="section" className="legz-card mt-8 max-w-2xl">
        <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-4">
          <Field id="c-name" label="Name" value={form.name} onChange={(v) => set("name", v)} error={show("name")} autoComplete="name" required />
          <Field id="c-email" label="Email" type="email" value={form.email} onChange={(v) => set("email", v)} error={show("email")} autoComplete="email" />
          <Field id="c-phone" label="Phone" type="tel" value={form.phone} onChange={(v) => set("phone", v)} error={show("phone")} autoComplete="tel" />
          {show("reply") && (
            <p className="legz-err" role="alert"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {show("reply")}</p>
          )}
          <div className="legz-input">
            <label htmlFor="c-message">Message</label>
            <textarea id="c-message" className="legz-field min-h-32 py-3" value={form.message} onChange={(e) => set("message", e.target.value)} aria-invalid={show("message") ? true : undefined} />
            {show("message") && <span className="legz-err"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {show("message")}</span>}
          </div>
          <button type="submit" className="legz-btn legz-btn--primary legz-btn--lg" disabled={chat.isPending}>
            {chat.isPending ? "Sending…" : "Send message"}
          </button>
        </form>
        {reply && <p className="legz-muted mt-4" role="status">{reply}</p>}
      </Reveal>
    </StoreLayout>
  );
}

function Field({ id, label, value, onChange, error, type = "text", autoComplete, required }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string; type?: string; autoComplete?: string; required?: boolean }) {
  return (
    <div className="legz-input">
      <label htmlFor={id}>{label}{required ? "" : " (optional if the other reply field is filled)"}</label>
      <input id={id} className="legz-field" type={type} value={value} autoComplete={autoComplete} onChange={(e) => onChange(e.target.value)} aria-required={required || undefined} aria-invalid={error ? true : undefined} />
      {error && <span className="legz-err"><AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> {error}</span>}
    </div>
  );
}

export type ContactForm = {
  name: string;
  email: string;
  phone: string;
  message: string;
};

export type ContactErrors = Partial<Record<keyof ContactForm | "reply", string>>;

export const EMPTY_CONTACT: ContactForm = { name: "", email: "", phone: "", message: "" };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[+()\d\s.-]{7,20}$/;

/** Phone or email is required so a reply is possible. Same rules on every viewport. */
export function validateContact(f: ContactForm): ContactErrors {
  const e: ContactErrors = {};
  if (!f.name.trim()) e.name = "Enter your name";
  const email = f.email.trim();
  const phone = f.phone.trim();
  if (!email && !phone) e.reply = "Enter a phone number or an email so we can reply";
  if (email && !EMAIL.test(email)) e.email = "Enter a valid email, like name@example.com";
  if (phone && !PHONE.test(phone)) e.phone = "Enter a phone number we can reply to";
  if (!f.message.trim()) e.message = "Tell us what you need";
  else if (f.message.trim().length < 8) e.message = "Add a little more detail so we can help";
  return e;
}

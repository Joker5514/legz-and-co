export type CheckoutForm = {
  fullName: string;
  email: string;
  phone: string;
  street1: string;
  street2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};

export type FieldErrors = Partial<Record<keyof CheckoutForm, string>>;

export const EMPTY_FORM: CheckoutForm = {
  fullName: "", email: "", phone: "", street1: "", street2: "", city: "", state: "", postalCode: "", country: "US",
};

/** Order matters: the first error gets focus. */
export const FIELD_ORDER: (keyof CheckoutForm)[] = ["fullName", "email", "phone", "street1", "street2", "city", "state", "postalCode", "country"];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Client-side hints only; the server's zod schema is authoritative. */
export function validateCheckout(
  f: CheckoutForm,
  opts: { addressRequired?: boolean } = {},
): FieldErrors {
  const e: FieldErrors = {};
  if (!f.fullName.trim()) e.fullName = "Enter your full name";
  // Contact: email or phone (backend orders.create accepts either).
  if (!f.email.trim() && !f.phone.trim())
    e.email = "Enter an email or phone for your receipt and tracking";
  else if (f.email.trim() && !EMAIL.test(f.email.trim()))
    e.email = "Enter a valid email, like name@example.com";
  if (f.phone.trim() && f.phone.replace(/\D/g, "").length < 7)
    e.phone = "Enter a phone number we can reach you at";
  // Pickup needs no address (backend contract); delivery/shipping do.
  if (opts.addressRequired === false) return e;
  if (!f.street1.trim()) e.street1 = "Enter a street address";
  if (!f.city.trim()) e.city = "Enter a city";
  if (f.country === "US" && !f.state.trim()) e.state = "Enter a state";
  const zip = f.postalCode.trim();
  if (!zip) e.postalCode = f.country === "US" ? "Enter a 5-digit ZIP" : "Enter a postal code";
  else if (f.country === "US" && !/^\d{5}(-\d{4})?$/.test(zip)) e.postalCode = "Enter a 5-digit ZIP";
  return e;
}

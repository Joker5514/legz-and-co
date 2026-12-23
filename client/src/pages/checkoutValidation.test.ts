import { describe, expect, it } from "vitest";
import { EMPTY_FORM, validateCheckout } from "./checkoutValidation";

const ok = { ...EMPTY_FORM, fullName: "A B", email: "a@b.co", street1: "1 Main", city: "Mobile", state: "AL", postalCode: "36602" };

describe("validateCheckout", () => {
  it("accepts a complete US address", () => expect(validateCheckout(ok)).toEqual({}));
  it("flags a short US ZIP with the mockup copy", () => expect(validateCheckout({ ...ok, postalCode: "366" }).postalCode).toBe("Enter a 5-digit ZIP"));
  it("allows ZIP+4", () => expect(validateCheckout({ ...ok, postalCode: "36602-1234" })).toEqual({}));
  it("does not apply US ZIP rules abroad", () => expect(validateCheckout({ ...ok, country: "GB", state: "", postalCode: "SW1A 1AA" })).toEqual({}));
  it("requires the core fields", () => {
    expect(Object.keys(validateCheckout(EMPTY_FORM)).sort()).toEqual(["city", "email", "fullName", "postalCode", "state", "street1"]);
  });
  it("rejects a malformed email", () => expect(validateCheckout({ ...ok, email: "nope" }).email).toMatch(/valid email/));
  it("pickup needs no address, but needs email or phone", () => {
    const pickup = { ...EMPTY_FORM, fullName: "A B", phone: "251-555-0100" };
    expect(validateCheckout(pickup, { addressRequired: false })).toEqual({});
    expect(validateCheckout({ ...pickup, phone: "" }, { addressRequired: false }).email)
      .toMatch(/email or phone/);
  });
});

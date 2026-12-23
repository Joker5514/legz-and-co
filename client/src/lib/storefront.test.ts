import { describe, expect, it } from "vitest";
import { isAuthError } from "./authError";
import { isFaithProduct, isProfanityProduct, productPriceCents, visibleInGallery } from "./catalog";
import { personalizationPayload, personalizationText } from "./personalization";
import { EMPTY_CONTACT, validateContact } from "../pages/contactValidation";
import { orderItemLabel } from "./orderItemLabel";
import { BRAND } from "@shared/brand";

describe("brand spelling", () => {
  it("uses LEGZ & CO. everywhere the client reads the brand name", () => {
    expect(BRAND.name).toBe("LEGZ & CO.");
    expect(BRAND.name).not.toMatch(/Legs/i);
    expect(BRAND.logo).toBe("/logo.svg");
    expect(BRAND.tagline).toBe("Wear Your Identity");
  });
});

describe("auth errors", () => {
  it("treats UNAUTHORIZED as a sign-in gate", () => {
    expect(isAuthError({ data: { code: "UNAUTHORIZED" } })).toBe(true);
    expect(isAuthError({ data: { code: "INTERNAL_SERVER_ERROR" } })).toBe(false);
  });
});

describe("personalization", () => {
  it("captures the actual text before payment", () => {
    expect(personalizationPayload("  Jordan  ")).toEqual({ text: "Jordan" });
    expect(personalizationText({ text: "Jordan" })).toBe("Jordan");
    expect(personalizationPayload("")).toBeUndefined();
  });
});

describe("catalogue galleries", () => {
  const faith = { id: 1, name: "Sunday tee", category: "Faith", basePrice: "24.00" };
  const rude = { id: 2, name: "Damn graphic", category: "Graphic", basePrice: "22.00" };
  it("keeps profanity designs out of faith galleries", () => {
    expect(isFaithProduct(faith)).toBe(true);
    expect(isProfanityProduct(rude)).toBe(true);
    expect(visibleInGallery([faith, rude], "faith").map((p) => p.id)).toEqual([1]);
  });
  it("prices from catalogue decimals, not invented amounts", () => {
    expect(productPriceCents(faith, "2.00")).toBe(2600);
  });
});

describe("order item labels", () => {
  it("shows catalogue name, colour and size without raw ids", () => {
    expect(orderItemLabel({ productName: "Crown graphic tee", color: "Black", size: "M", quantity: 1 })).toBe("Crown graphic tee · Black / M × 1");
  });
  it("falls back to a neutral label when the lookup fails", () => {
    expect(orderItemLabel({ productName: null, quantity: 2 })).toBe("Item × 2");
    expect(orderItemLabel({ quantity: 1 })).not.toMatch(/Product #/);
  });
});

describe("contact form", () => {
  it("requires a phone or email so a reply is possible", () => {
    expect(validateContact(EMPTY_CONTACT).reply).toMatch(/phone number or an email/);
    expect(validateContact({ name: "Randy", email: "", phone: "2515550100", message: "Need a custom tee" })).toEqual({});
    expect(validateContact({ name: "Randy", email: "randy@example.com", phone: "", message: "Need a custom tee" })).toEqual({});
  });
});

import { describe, expect, it } from "vitest";
import {
  customizationSummary, dollarsToCents, filterSortProducts, fulfillmentOptions,
  personalizationFromCustomization,
  nameRequired, nextStep, ownerHomeState, productCategories,
  validateContact, validateFulfillment, validatePersonalization,
} from "./storefront";

const products = [
  { id: 1, name: "Faith Hoodie", description: "Warm", category: "Hoodies", basePrice: "40.00", isCustomizable: true, createdAt: "2026-12-01" },
  { id: 2, name: "Hope Tee", description: "Soft faith tee", category: "Tees", basePrice: "20.00", isCustomizable: false, createdAt: "2026-12-10" },
  { id: 3, name: "Love Crewneck", description: null, category: "Tees", basePrice: "30.00", isCustomizable: true, createdAt: "2026-12-05" },
];

describe("shop search/filter/sort", () => {
  it("searches name, description and category", () => {
    expect(filterSortProducts(products, { search: "faith" }).map((p) => p.id)).toEqual([2, 1]);
    expect(filterSortProducts(products, { search: "hoodies" }).map((p) => p.id)).toEqual([1]);
  });
  it("filters category + customizable and sorts by price/name/newest", () => {
    expect(filterSortProducts(products, { category: "Tees", sort: "price-low" }).map((p) => p.id)).toEqual([2, 3]);
    expect(filterSortProducts(products, { customizableOnly: true, sort: "name" }).map((p) => p.id)).toEqual([1, 3]);
    expect(filterSortProducts(products, { sort: "price-high" }).map((p) => p.id)).toEqual([1, 3, 2]);
    expect(productCategories(products)).toEqual(["Hoodies", "Tees"]);
  });
});

describe("personalization validation (conew paid-name failure)", () => {
  it("requires the name for a name add-on variant or opt-in", () => {
    expect(nameRequired({ variantName: "Add name +$5" })).toBe(true);
    expect(validatePersonalization({ variantName: "Personalized name", personalizationName: " " })).toMatch(/Enter the name/);
    expect(validatePersonalization({ addName: true, personalizationName: "Mama" })).toBeNull();
    expect(validatePersonalization({ isCustomizable: true })).toBeNull();
    expect(validatePersonalization({ addName: true, personalizationName: "x".repeat(61) })).toMatch(/60/);
  });
});

const status = {
  pickup: { enabled: true, location: "Mobile", hours: "Sat 10-2" },
  delivery: { enabled: true, area: "Mobile only", feeCents: 500 },
  shipping: { enabled: false, feeCents: null, freeThresholdCents: null },
};
describe("fulfillment selection", () => {
  it("only offers owner-enabled options with owner fees", () => {
    expect(fulfillmentOptions(status).map((o) => [o.kind, o.feeCents])).toEqual([["pickup", 0], ["delivery", 500]]);
    expect(fulfillmentOptions(null)).toEqual([]);
  });
  it("requires a valid choice when options exist", () => {
    expect(validateFulfillment(status, "")).toMatch(/Choose/);
    expect(validateFulfillment(status, "shipping")).toMatch(/isn't offered/);
    expect(validateFulfillment(status, "pickup")).toBeNull();
    expect(validateFulfillment(null, "")).toBeNull();
  });
});

describe("contact + customization + owner states", () => {
  it("requires phone or email and validates both", () => {
    expect(validateContact({})).toMatch(/phone number or an email/);
    expect(validateContact({ email: "nope" })).toMatch(/valid email/);
    expect(validateContact({ phone: "251-555-0100" })).toBeNull();
  });
  it("summarizes preserved selections incl. fulfillment", () => {
    expect(customizationSummary({ size: "L", color: "Black", personalizationName: "Mama", fulfillment: { kind: "pickup" } }))
      .toEqual(["Size: L", "Color: Black", "Name on it: Mama", "Get it by: pickup"]);
    expect(customizationSummary(null)).toEqual([]);
  });
  it("one next step, never for unpaid", () => {
    expect(nextStep("confirmed", "paid")).toEqual({ label: "Start making", to: "processing" });
    expect(nextStep("processing", "paid")?.label).toBe("Ready");
    expect(nextStep("shipped", "paid")?.label).toBe("Completed");
    expect(nextStep("pending", "unpaid")).toBeNull();
    expect(nextStep("delivered", "paid")).toBeNull();
  });
  it("owner summary rendering states", () => {
    expect(ownerHomeState(null).headline).toMatch(/Loading/);
    expect(ownerHomeState({ state: "live", salesPaused: false, needsAttention: [] }))
      .toMatchObject({ headline: "Your store is open", canPause: true, canResume: false });
    expect(ownerHomeState({ state: "paused", salesPaused: true, needsAttention: [{ kind: "x", count: 1, message: "Sales are paused." }] }))
      .toMatchObject({ headline: "Sales are paused", canResume: true, attention: ["Sales are paused."] });
    expect(ownerHomeState({ state: "draft" }).headline).toMatch(/isn't published/);
  });
  it("parses owner-typed dollars to cents without floats", () => {
    expect(dollarsToCents("$19.99")).toBe(1999);
    expect(dollarsToCents("20")).toBe(2000);
    expect(dollarsToCents("20.5")).toBe(2050);
    expect(dollarsToCents("abc")).toBeNull();
    expect(dollarsToCents("-5")).toBeNull();
  });
});

describe("backend contract adoption (Dec 23 integration)", () => {
  it("prefers backend fulfillmentOptions[] with settings fees", () => {
    const s = { ...status, fulfillmentOptions: [
      { method: "pickup" as const, enabled: true, feeCents: 0, location: "Mobile", hours: "Sat 10-2" },
      { method: "delivery" as const, enabled: false, feeCents: 500, area: "Mobile" },
      { method: "shipping" as const, enabled: true, feeCents: 695, freeThresholdCents: 7500 },
    ]};
    expect(fulfillmentOptions(s).map((o) => [o.kind, o.feeCents]))
      .toEqual([["pickup", 0], ["shipping", 695]]);
  });
  it("extracts personalization contract from stored customization", () => {
    expect(personalizationFromCustomization({ personalization: { text: "Mama", nameAddOn: true, selected: true } }))
      .toEqual({ text: "Mama", nameAddOn: true, selected: true });
    expect(personalizationFromCustomization({ personalizationName: "Mama", addName: true }))
      .toEqual({ text: "Mama", nameAddOn: true, selected: true });
    expect(personalizationFromCustomization({ size: "L" })).toBeUndefined();
    expect(personalizationFromCustomization(null)).toBeUndefined();
  });
  it("summarizes nested personalization text", () => {
    expect(customizationSummary({ personalization: { text: "Mama" } })).toEqual(["Name on it: Mama"]);
  });
});

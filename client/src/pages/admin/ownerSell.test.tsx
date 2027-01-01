import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { SellScreen, type MethodOption } from "./OwnerSell";

const methods: MethodOption[] = [
  {
    method: "tap_to_pay", label: "Tap to Pay", hint: "Customer taps card/phone on this phone",
    available: false, reason: "Tap to Pay needs the Legz app on a supported phone.",
  },
  { method: "terminal", label: "Square Terminal", hint: "Send the total to your Terminal", available: false, reason: "No Square Terminal is paired yet." },
  { method: "payment_link", label: "Payment link / QR", hint: "Customer pays on their own phone", available: false, reason: "Demo mode" },
  { method: "cash", label: "Cash", hint: "Record cash handed to you", available: true },
];

describe("Owner sell screen", () => {
  it("renders catalog, cart, big method buttons and honest unavailable reasons", () => {
    const html = renderToString(
      <SellScreen
        products={[{
          id: 1, name: "New Year Tee", basePriceCents: 1100, imageUrl: null,
          variants: [{ id: 9, name: "Large", priceModifierCents: 0, stock: 0, status: "active" }],
        }]}
        cart={[{ key: "k1", productId: 1, name: "New Year Tee", unitCents: 1100, quantity: 2 }]}
        methods={methods}
        banner="Demo mode: no charge is made."
        onAddProduct={() => {}}
        onAddCustom={() => {}}
        onSetQuantity={() => {}}
        onRemove={() => {}}
        onCheckout={() => {}}
      />,
    );
    expect(html).toContain("Take a payment");
    expect(html).toContain("New Year Tee");
    expect(html).toContain("Tap to Pay");
    expect(html).toContain("needs the Legz app");
    expect(html).toContain("No Square Terminal is paired yet");
    expect(html).toContain("Cash");
    expect(html).toContain("Custom item");
    expect(html).toContain("Demo mode: no charge is made.");
  });
});

export type OrderItemBits = {
  productName?: string | null;
  color?: string | null;
  size?: string | null;
  variantName?: string | null;
  quantity: number;
};

/** Shopper-facing order line. Never falls back to a raw product or variant id. */
export function orderItemLabel({ productName, color, size, variantName, quantity }: OrderItemBits): string {
  const name = productName?.trim() || "Item";
  const options = [color, size].map((v) => v?.trim()).filter(Boolean);
  const detail = options.length ? options.join(" / ") : variantName?.trim();
  return name + (detail ? " · " + detail : "") + " × " + quantity;
}

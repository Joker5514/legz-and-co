import { trpc } from "@/lib/trpc";
import { orderItemLabel } from "@/lib/orderItemLabel";
import { personalizationText } from "@/lib/personalization";

type Item = {
  productId: number;
  variantId?: number | null;
  quantity: number;
  customizationData?: unknown;
};

/** Resolves catalogue name, size and colour for an order line. */
export function OrderItemSummary({ item }: { item: Item }) {
  const product = trpc.products.getById.useQuery({ id: item.productId }, { enabled: item.productId > 0, retry: false });
  const variants = trpc.products.getVariants.useQuery(
    { productId: item.productId },
    { enabled: item.productId > 0 && !!item.variantId, retry: false },
  );
  const variant = variants.data?.find((v) => v.id === item.variantId);
  const custom = personalizationText(item.customizationData);
  const label = product.isLoading
    ? "Loading item…"
    : orderItemLabel({
        productName: product.data?.name,
        color: variant?.color,
        size: variant?.size,
        variantName: variant?.name,
        quantity: item.quantity,
      });

  return (
    <span>
      {label}
      {custom && <span className="block legz-muted">Personalization: {custom}</span>}
    </span>
  );
}

export default OrderItemSummary;

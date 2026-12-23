import { useEffect, useMemo, useState } from "react";
import { Link, useRoute } from "wouter";
import { Heart, Loader2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { trpc } from "@/lib/trpc";
import { MoneyText } from "@/components/legz/MoneyText";
import { ErrorState } from "@/components/legz/ErrorState";
import { Reveal } from "@/components/legz/Reveal";
import { StoreLayout } from "@/components/legz/StoreLayout";
import { TeeStage } from "@/components/legz/TeeStage";
import { TrustBar } from "@/components/legz/TrustBar";
import { productPriceCents, uniqueSorted } from "@/lib/catalog";
import { PERSONALIZATION_MAX, personalizationPayload } from "@/lib/personalization";

type Saved = { color: string; size: string; personalization: string; quantity: number };

function storageKey(id: number) {
  return "legz-pdp-" + id;
}

function readSaved(id: number): Saved | null {
  try {
    const raw = sessionStorage.getItem(storageKey(id));
    return raw ? (JSON.parse(raw) as Saved) : null;
  } catch {
    return null;
  }
}

export default function ProductDetail() {
  const [, params] = useRoute("/products/:productId");
  const productId = params?.productId ? parseInt(params.productId, 10) : 0;
  const { isAuthenticated } = useAuth();
  const productQuery = trpc.products.getById.useQuery({ id: productId }, { enabled: !!productId, retry: false });
  const variantsQuery = trpc.products.getVariants.useQuery({ productId }, { enabled: !!productId, retry: false });
  const addToCart = trpc.cart.addItem.useMutation();
  const addWish = trpc.wishlist.add.useMutation();
  const utils = trpc.useUtils();

  const saved = productId ? readSaved(productId) : null;
  const [color, setColor] = useState(saved?.color ?? "");
  const [size, setSize] = useState(saved?.size ?? "");
  const [personalization, setPersonalization] = useState(saved?.personalization ?? "");
  const [quantity, setQuantity] = useState(saved?.quantity ?? 1);

  const product = productQuery.data;
  const variants = variantsQuery.data ?? [];
  const colors = uniqueSorted(variants.map((v) => v.color));
  const sizes = uniqueSorted(variants.map((v) => v.size));

  useEffect(() => {
    if (!productId) return;
    sessionStorage.setItem(storageKey(productId), JSON.stringify({ color, size, personalization, quantity }));
  }, [productId, color, size, personalization, quantity]);

  const selected = useMemo(() => {
    if (!variants.length) return null;
    return variants.find((v) => (!color || v.color === color) && (!size || v.size === size)) ?? null;
  }, [variants, color, size]);

  const unitCents = product ? productPriceCents(product, selected?.priceModifier) : null;
  const lineCents = unitCents !== null ? unitCents * quantity : null;
  const needsVariant = variants.length > 0;
  const variantReady = !needsVariant || (!!selected && (!colors.length || !!color) && (!sizes.length || !!size));

  const onAdd = async () => {
    if (!product) return;
    if (!isAuthenticated) {
      window.location.href = getLoginUrl();
      return;
    }
    if (!variantReady) {
      toast.error("Choose a size and colour before adding to cart.");
      return;
    }
    try {
      await addToCart.mutateAsync({
        productId: product.id,
        quantity,
        variantId: selected?.id,
        customizationData: personalizationPayload(personalization),
      });
      await Promise.all([utils.cart.getItems.invalidate(), utils.cart.quote.invalidate()]);
      toast.success("Added to cart");
    } catch {
      toast.error("Couldn't add that to the cart. Sign in and try again.");
    }
  };

  if (productQuery.isLoading) {
    return (
      <StoreLayout>
        <div className="flex min-h-[40vh] items-center justify-center" role="status">
          <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
          <span className="sr-only">Loading this piece…</span>
        </div>
      </StoreLayout>
    );
  }

  if (productQuery.error) {
    return (
      <StoreLayout>
        <div className="legz-card">
          <ErrorState headingLevel={1} title="We couldn't load this piece" body="Check your connection and try again." onRetry={() => void productQuery.refetch()} retrying={productQuery.isFetching} />
        </div>
      </StoreLayout>
    );
  }

  if (!product) {
    return (
      <StoreLayout>
        <div className="legz-card text-center">
          <h1 className="legz-h2">Piece not found</h1>
          <Link href="/products" className="legz-btn legz-btn--secondary mt-4">Back to shop</Link>
        </div>
      </StoreLayout>
    );
  }

  return (
    <StoreLayout sticky>
      <p className="text-sm legz-faint">
        <Link href="/products" className="legz-link">Shop</Link>
        {product.category && <> / {product.category}</>}
        {" / "}
        <span className="legz-muted">{product.name}</span>
      </p>
      <div className="mt-5 grid items-start gap-8 lg:grid-cols-[1.1fr_.9fr]">
        <Reveal i={0}>
          <TeeStage interactive alt={product.name + (color ? " in " + color : "") + " preview"} className="w-full" label={<span className="legz-badge">Mockup</span>} />
          {colors.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-3">
              {colors.map((c) => (
                <button key={c} type="button" className="legz-btn legz-btn--ghost legz-btn--sm" aria-pressed={color === c} onClick={() => setColor(c)}>
                  {c}
                </button>
              ))}
            </div>
          )}
        </Reveal>
        <Reveal i={1} as="section" className="flex flex-col gap-5">
          {product.category && <span className="legz-badge legz-badge--gold self-start">{product.category}</span>}
          <h1 className="legz-h2">{product.name}</h1>
          <div className="flex flex-wrap items-baseline gap-3">
            <MoneyText cents={unitCents} className="text-[28px] font-bold" />
            <Link href="/reviews" className="text-sm legz-faint">Verified reviews</Link>
          </div>
          {product.description && <p className="legz-muted">{product.description}</p>}

          {colors.length > 0 && (
            <fieldset>
              <legend className="mb-2 font-semibold">Colour: {color || "Choose"}</legend>
              <div className="flex flex-wrap gap-2">
                {colors.map((c) => (
                  <button key={c} type="button" className="legz-chip" aria-pressed={color === c} onClick={() => setColor(c)}>{c}</button>
                ))}
              </div>
            </fieldset>
          )}

          {sizes.length > 0 && (
            <fieldset>
              <legend className="mb-2 flex w-full items-center justify-between font-semibold">
                Size
                <Link href="/policies" className="legz-link text-sm font-normal">Policies</Link>
              </legend>
              <div className="flex flex-wrap gap-2">
                {sizes.map((s) => {
                  const match = variants.find((v) => v.size === s && (!color || v.color === color));
                  const oos = match ? (match.stock ?? 0) <= 0 : false;
                  return (
                    <button key={s} type="button" className="legz-chip" aria-pressed={size === s} disabled={oos} onClick={() => setSize(s)}>
                      {s}{oos ? " · sold out" : ""}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          )}

          {needsVariant && !colors.length && !sizes.length && (
            <fieldset>
              <legend className="mb-2 font-semibold">Option</legend>
              <div className="flex flex-wrap gap-2">
                {variants.map((v) => (
                  <button key={v.id} type="button" className="legz-chip" aria-pressed={selected?.id === v.id} onClick={() => { setColor(v.color ?? ""); setSize(v.size ?? v.name); }}>
                    {v.name}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          {product.isCustomizable && (
            <div className="legz-input">
              <label htmlFor="personalize">Personalise (optional)</label>
              <input
                id="personalize"
                className="legz-field"
                maxLength={PERSONALIZATION_MAX}
                value={personalization}
                onChange={(e) => setPersonalization(e.target.value)}
                placeholder="Name or short line — up to 20 characters"
              />
              <p className="text-sm legz-faint">The exact text is saved on the cart line before payment.</p>
            </div>
          )}

          <div className="flex items-center gap-3">
            <span className="font-semibold">Quantity</span>
            <div className="legz-qty" role="group" aria-label="Quantity">
              <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label="Decrease quantity" onClick={() => setQuantity((q) => Math.max(1, q - 1))}><Minus className="h-4 w-4" /></button>
              <span className="legz-qty__v">{quantity}</span>
              <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label="Increase quantity" onClick={() => setQuantity((q) => Math.min(999, q + 1))}><Plus className="h-4 w-4" /></button>
            </div>
          </div>

          <p className="text-sm legz-muted">
            Line total: <MoneyText cents={lineCents} className="font-semibold" />
            {" "}· shipping and tax are calculated in the cart.
          </p>

          <div className="hidden gap-3 sm:flex">
            <button type="button" className="legz-btn legz-btn--primary legz-btn--lg flex-1" onClick={() => void onAdd()} disabled={addToCart.isPending}>
              {isAuthenticated ? "Add to cart" : "Sign in to add to cart"}
            </button>
            <button
              type="button"
              className="legz-btn legz-btn--ghost legz-btn--icon"
              aria-label="Save to wishlist"
              onClick={async () => {
                if (!isAuthenticated) { window.location.href = getLoginUrl(); return; }
                try {
                  await addWish.mutateAsync({ productId: product.id, variantId: selected?.id });
                  toast.success("Saved to wishlist");
                } catch {
                  toast.error("Couldn't save that piece.");
                }
              }}
            >
              <Heart className="h-5 w-5" />
            </button>
          </div>
          <TrustBar className="flex-col items-start" items={["Secure checkout via Square", "Personalization text is stored before payment"]} />
          {(selected?.material || product.sku) && (
            <details className="legz-card">
              <summary className="cursor-pointer font-semibold">Details</summary>
              <ul className="mt-3 space-y-1 text-sm legz-muted">
                {selected?.material && <li>Material: {selected.material}</li>}
                {product.sku && <li>SKU: {product.sku}</li>}
              </ul>
            </details>
          )}
        </Reveal>
      </div>
      <div className="legz-stickybar">
        <div className="flex flex-col">
          <span className="text-xs legz-faint">{product.name}{size ? " · " + size : ""}</span>
          <MoneyText cents={lineCents} className="font-bold" />
        </div>
        <button type="button" className="legz-btn legz-btn--primary flex-1" onClick={() => void onAdd()} disabled={addToCart.isPending}>
          {isAuthenticated ? "Add to cart" : "Sign in to add to cart"}
        </button>
      </div>
    </StoreLayout>
  );
}

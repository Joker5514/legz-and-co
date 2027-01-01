import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { Heart, Loader2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { CutoffBanner } from "@/components/legz/CutoffBanner";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { BrandName } from "@/components/legz/BrandName";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { MoneyText } from "@/components/legz/MoneyText";
import { SignInCta } from "@/components/legz/SignInCta";
import { decimalToCents } from "@/components/legz/money";
import { fulfillmentOptions, nameRequired, validatePersonalization } from "./storefront";
import { applyPageMeta, previewProductMeta, productPageMeta, unavailablePageMeta } from "@/lib/pageMeta";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { turnaroundCopy } from "@/lib/shopFacts";
import { stagingBySlug } from "@shared/conewCatalog";

/**
 * Product page: size/color/material come from real variants and the chosen
 * variantId + personalization ride into cart.addItem customizationData, so
 * they survive cart → checkout → owner make-sheet (conew reset failure).
 * A paid name add-on cannot be added without the name.
 */
export default function ProductDetail() {
  const [, params] = useRoute("/products/:productId");
  const [, navigate] = useLocation();
  const previewSlug = params?.productId?.startsWith("preview-") ? params.productId.slice(8) : null;
  const preview = previewSlug ? stagingBySlug(previewSlug) : undefined;
  // Strict numeric id: preview slugs must never parseInt to NaN (that
  // poisoned the meta path to /products/NaN for all 67 staging designs).
  const productId = params?.productId && /^\d+$/.test(params.productId) ? Number(params.productId) : 0;
  const { isAuthenticated, loading: authLoading } = useAuth();
  const productQ = trpc.products.getById.useQuery({ id: productId }, { enabled: productId > 0, retry: false });
  const variantsQ = trpc.products.getVariants.useQuery({ productId }, { enabled: productId > 0, retry: false });
  const status = trpc.owner.storeStatus.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const addToCart = trpc.cart.addItem.useMutation();
  const addToWishlist = trpc.wishlist.add.useMutation();
  const utils = trpc.useUtils();

  const [variantId, setVariantId] = useState<number | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [addName, setAddName] = useState(false);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [variantError, setVariantError] = useState<string | null>(null);

  const product = productQ.data;

  // Dynamic SEO/social meta from the real product (name, description,
  // image); missing/inactive products are noindexed, never shared as live.
  useEffect(() => {
    if (previewSlug) {
      const path = `/products/preview-${previewSlug}`;
      applyPageMeta(document, path, window.location.origin,
        preview ? previewProductMeta(preview) : unavailablePageMeta(path));
      return;
    }
    const path = `/products/${params?.productId ?? ""}`;
    if (product) {
      applyPageMeta(document, path, window.location.origin, productPageMeta(product));
    } else if (productId <= 0 || productQ.isError || (productQ.isSuccess && !product)) {
      applyPageMeta(document, path, window.location.origin, unavailablePageMeta(path));
    }
  }, [preview, previewSlug, params?.productId, product, productId, productQ.isError, productQ.isSuccess]);
  const variants = useMemo(() => variantsQ.data ?? [], [variantsQ.data]);
  const variant = variants.find((v: any) => v.id === variantId) ?? null;
  const mustName = nameRequired({ isCustomizable: product?.isCustomizable, variantName: variant?.name, addName });
  const baseCents = product ? decimalToCents(product.basePrice) : null;
  const modCents = variant ? decimalToCents(variant.priceModifier) ?? 0 : 0;
  const options = fulfillmentOptions(status.data as any);

  const onAdd = async () => {
    if (!product) return;
    if (variants.length > 0 && !variant) {
      setVariantError("Pick a size/color option first — that's what we'll make for you.");
      document.getElementById("variant-group")?.focus();
      return;
    }
    const err = validatePersonalization({
      isCustomizable: product.isCustomizable, variantName: variant?.name,
      addName, personalizationName: name,
    });
    setNameError(err);
    if (err) { document.getElementById("pers-name")?.focus(); return; }
    try {
      await addToCart.mutateAsync({
        productId: product.id,
        quantity,
        variantId: variant?.id,
        // Backend personalization contract: priced/validated server-side.
        personalization: (addName || mustName || name.trim())
          ? { text: name.trim() || undefined, nameAddOn: addName, selected: true }
          : undefined,
        customizationData: {
          size: variant?.size ?? undefined,
          color: variant?.color ?? undefined,
          material: variant?.material ?? undefined,
          variantName: variant?.name ?? undefined,
          personalizationName: name.trim() || undefined,
        },
      });
      await Promise.all([utils.cart.quote.invalidate(), utils.cart.getItems.invalidate()]);
      toast.success("Added to cart — your size, color" + (name.trim() ? " and name" : "") + " are saved on it.");
      navigate("/cart");
    } catch (e: any) {
      toast.error(e?.data?.code === "UNAUTHORIZED"
        ? "Sign in first so we can save your cart."
        : (e?.data?.code === "BAD_REQUEST" || e?.data?.code === "PRECONDITION_FAILED") && e?.message
          ? e.message
          : "Couldn't add that to your cart. Your choices are still here — try again.");
    }
  };

  let body: React.ReactNode;
  if (previewSlug) {
    body = preview ? (
      <div className="grid gap-8 mt-6 md:grid-cols-2">
        <img src={preview.imageUrl} alt={preview.name} className="w-full max-h-[640px] object-contain bg-black/40 rounded-2xl" style={{ border: "1px solid rgba(212,175,55,.4)" }} />
        <div className="flex flex-col gap-5">
          <div>
            <p className="text-[0.7rem] font-semibold uppercase tracking-[0.22em]" style={{ color: "#d4af37" }}>{preview.category} · Staging preview</p>
            <h1 className="legz-h1 mt-2" style={{ fontSize: "2.25rem" }}>{preview.name}</h1>
            <p className="text-3xl font-bold mt-2"><MoneyText cents={decimalToCents(preview.basePrice)} fallback="Price at launch" /></p>
            <p className="legz-muted mt-3">{preview.description}</p>
          </div>
          <div>
            <h2 className="font-semibold mb-2">Sizes</h2>
            <ul className="flex flex-wrap gap-2">{preview.sizes.map((z) => <li key={z} className="legz-btn legz-btn--ghost legz-btn--sm" aria-label={"Size " + z}>{z}</li>)}</ul>
          </div>
          {preview.colors.length > 0 && (
            <div>
              <h2 className="font-semibold mb-2">Colors</h2>
              <ul className="flex flex-wrap gap-2">{preview.colors.map((c) => <li key={c} className="legz-btn legz-btn--ghost legz-btn--sm">{c}</li>)}</ul>
              <p className="text-sm legz-muted mt-2">Add a name for +$5.</p>
            </div>
          )}
          <p className="legz-card text-sm" role="status"><strong>Staging preview.</strong> This design is staged for owner approval — ordering opens at launch. Checkout stays closed until the owner confirms store rules.</p>
          <div className="flex flex-wrap gap-3"><Link href={`/try-on?product=${preview.slug}`} className="legz-btn legz-btn--primary legz-btn--lg">Virtual Try-On</Link><Link href="/products" className="legz-btn legz-btn--ghost legz-btn--lg">Browse all designs</Link></div>
        </div>
      </div>
    ) : (
      <div className="legz-card mt-8"><EmptyState headingLevel={1} title="Design not found" body="That preview link doesn't point at a design." action={<Link href="/products" className="legz-btn legz-btn--primary">Shop all designs</Link>} /></div>
    );
  } else if (productId <= 0) {
    body = <div className="legz-card mt-8"><EmptyState headingLevel={1} title="Product not found"
      body="That link doesn't point at a product." action={<Link href="/products" className="legz-btn legz-btn--primary">Shop all products</Link>} /></div>;
  } else if (productQ.isLoading) {
    body = <div className="flex min-h-[40vh] items-center justify-center" role="status">
      <Loader2 className="h-8 w-8 animate-spin motion-reduce:animate-none" aria-hidden="true" />
      <span className="sr-only">Loading product…</span></div>;
  } else if (productQ.error && !product) {
    body = <div className="legz-card mt-8"><ErrorState headingLevel={1} title="We couldn't load this product"
      body="Check your connection and try again." onRetry={() => void productQ.refetch()} retrying={productQ.isFetching} /></div>;
  } else if (!product) {
    body = <div className="legz-card mt-8"><EmptyState headingLevel={1} title="Product not found"
      body="It may have sold out or been taken down." action={<Link href="/products" className="legz-btn legz-btn--primary">Shop all products</Link>} /></div>;
  } else {
    body = (
      <div className="grid gap-8 mt-6 md:grid-cols-2">
        <div>
          {product.imageUrl ? (
            <img src={product.imageUrl} alt={product.name} className="w-full max-h-[560px] object-contain bg-black/40 rounded-2xl" />
          ) : (
            <div className="w-full h-96 rounded-2xl flex items-center justify-center legz-muted"
              style={{ background: "var(--ink-800)" }} aria-hidden="true"><BrandName /></div>
          )}
        </div>
        <div className="flex flex-col gap-5">
          <div>
            <h1 className="legz-h1" style={{ fontSize: "2.25rem" }}>{product.name}</h1>
            <p className="text-3xl font-bold mt-2">
              <MoneyText cents={baseCents !== null ? baseCents + modCents : null} fallback="Price at checkout" />
              {variant && modCents !== 0 && <span className="text-sm legz-muted font-normal"> (includes your option)</span>}
            </p>
            {product.description && <p className="legz-muted mt-3 whitespace-pre-wrap">{product.description}</p>}
            <p className="text-sm legz-muted mt-3">
              {product.category ? product.category + " · " : ""}
              {product.isCustomizable ? "Can be personalized with a name." : "Ready-made design."}
              {" " + turnaroundCopy(status.data?.turnaround)}
            </p>
            {options.length > 0 && (
              <p className="text-sm legz-muted">
                Get it by: {options.map((o) => o.label.toLowerCase()).join(", ")} — you choose at checkout, before you pay.
              </p>
            )}
          </div>

          {variants.length > 0 && (
            <fieldset>
              <legend className="font-semibold mb-2">Size / color / material</legend>
              <div id="variant-group" tabIndex={-1} className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                role="radiogroup" aria-label="Size, color and material options"
                aria-invalid={variantError ? true : undefined} aria-describedby={variantError ? "variant-err" : undefined}>
                {variants.map((v: any) => {
                  const selected = v.id === variantId;
                  // Positive stock is tracked; zero or null means made to order.
                  const madeToOrder = v.stock == null || v.stock === 0;
                  return (
                    <button key={v.id} type="button" role="radio" aria-checked={selected}
                      className={"legz-option text-left min-h-11" + (selected ? " legz-option--selected" : "")}
                      onClick={() => { setVariantId(v.id); setVariantError(null); }}>
                      <span>
                        <strong>{v.name}</strong>
                        <span className="block text-sm legz-muted">
                          {[v.size && "Size " + v.size, v.color, v.material].filter(Boolean).join(" · ") || "Standard"}
                          {madeToOrder ? " · Made to order" : ""}
                        </span>
                      </span>
                      {decimalToCents(v.priceModifier) ? <MoneyText cents={decimalToCents(v.priceModifier)} /> : null}
                    </button>
                  );
                })}
              </div>
              {variantError && <p id="variant-err" className="legz-err mt-2" role="alert">{variantError}</p>}
              <p className="text-sm legz-muted mt-2">
                Not sure on size? {status.data?.contactPhone || status.data?.contactEmail
                  ? <>Ask us before you order — <Link href="/support" className="legz-link">contact the store</Link> with the size you usually wear and we'll help you pick.</>
                  : "Sizes are listed on each option above; if yours isn't there, ask about a custom piece."}
              </p>
            </fieldset>
          )}

          {product.isCustomizable && (
            <div className="flex flex-col gap-3">
              <label className="flex items-center gap-3 min-h-11 font-semibold">
                <input type="checkbox" className="h-5 w-5" checked={addName || mustName}
                  disabled={mustName && !addName}
                  onChange={(e) => setAddName(e.target.checked)} />
                Add a name to it{mustName && !addName ? " (included with your option)"
                  : (status.data as any)?.personalization?.nameAddOnFeeCents != null
                    ? <> (+<MoneyText cents={(status.data as any).personalization.nameAddOnFeeCents} /> per item)</>
                    : " (paid add-on — the store hasn't set its price yet, so it can't be added until they do)"}
              </label>
              {(addName || mustName) && (
                <div className="legz-input">
                  <label htmlFor="pers-name">Name to put on it (required)</label>
                  <input id="pers-name" className="legz-field" value={name} maxLength={60}
                    autoComplete="off" placeholder="Exactly how it should read"
                    aria-invalid={nameError ? true : undefined}
                    aria-describedby={nameError ? "pers-err" : "pers-help"}
                    onChange={(e) => { setName(e.target.value); if (nameError) setNameError(null); }} />
                  {nameError
                    ? <span id="pers-err" className="legz-err" role="alert">{nameError}</span>
                    : <span id="pers-help" className="text-sm legz-faint">Check the spelling — we make it exactly like this.</span>}
                </div>
              )}
            </div>
          )}

          <div>
            <span id="qty-label" className="font-semibold block mb-2">Quantity</span>
            <div className="legz-qty" role="group" aria-labelledby="qty-label">
              <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label="Decrease quantity"
                disabled={quantity <= 1} onClick={() => setQuantity(quantity - 1)}>
                <Minus className="h-4 w-4" aria-hidden="true" /></button>
              <span className="legz-qty__v legz-num" aria-live="polite">{quantity}</span>
              <button type="button" className="legz-btn legz-btn--ghost legz-btn--icon" aria-label="Increase quantity"
                disabled={quantity >= 999} onClick={() => setQuantity(quantity + 1)}>
                <Plus className="h-4 w-4" aria-hidden="true" /></button>
            </div>
          </div>

          <p><Link href="/try-on" className="legz-btn legz-btn--ghost min-h-11">Virtual Try-On — preview it on you</Link></p>

          {!authLoading && !isAuthenticated ? (
            <div className="legz-option flex-wrap">
              <span>Sign in so your cart and choices are saved.</span>
              <SignInCta label="Sign in to add to cart" />
            </div>
          ) : (
            <div className="flex flex-wrap gap-3">
              <button type="button" className="legz-btn legz-btn--primary legz-btn--lg flex-1"
                disabled={addToCart.isPending} aria-busy={addToCart.isPending || undefined}
                onClick={() => void onAdd()}>
                {addToCart.isPending ? "Adding…" : "Add to cart"}
              </button>
              <button type="button" className="legz-btn legz-btn--secondary legz-btn--lg" aria-label={"Save " + product.name + " to wishlist"}
                disabled={addToWishlist.isPending}
                onClick={() => void (async () => {
                  try { await addToWishlist.mutateAsync({ productId: product.id, variantId: variant?.id }); toast.success("Saved to your wishlist."); }
                  catch { toast.error("Couldn't save that. Try again."); }
                })()}>
                <Heart className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          )}
          <p className="text-sm legz-faint">
            Price, tax and any delivery/shipping fee are shown in full at checkout before you pay on Square.
            Card details never touch this site.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      <main className="mx-auto max-w-[1280px] px-4 pb-16 pt-6 sm:px-10">
        <Link href="/products" className="legz-btn legz-btn--ghost legz-btn--sm">← Back to shop</Link>
        {body}
      </main>
      <StoreFooter />
    </div>
  );
}

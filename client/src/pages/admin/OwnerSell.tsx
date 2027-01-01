import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import QRCode from "qrcode";
import {
  Banknote,
  CreditCard,
  Link2,
  Minus,
  Nfc,
  Plus,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { trpc } from "@/lib/trpc";
import { OwnerShell } from "@/components/legz/OwnerShell";
import { MoneyText } from "@/components/legz/MoneyText";
import { InstallAppButton } from "@/components/InstallAppButton";
import { resolveAssetUrl } from "@/lib/apiBase";
import { createTapToPayCollector, methodStatus, type PosMethod } from "@/lib/payments";

/**
 * Owner in-person sale (/owner/sell) — big buttons, plain English.
 * Catalog + custom amount, local cart, server re-prices every sale.
 * Methods: Tap to Pay (native app only), Square Terminal, payment link
 * (QR), cash recorded. Demo/paused states say plainly that no charge
 * was made; a sale only shows Paid after Square confirms it.
 */

export interface SellProduct {
  id: number;
  name: string;
  basePriceCents: number;
  imageUrl: string | null;
  variants: {
    id: number;
    name: string;
    priceModifierCents: number;
    stock: number;
    status: string;
  }[];
}

export interface CartLine {
  key: string;
  productId?: number;
  variantId?: number;
  customName?: string;
  customUnitCents?: number;
  name: string;
  unitCents: number;
  quantity: number;
}

export interface MethodOption {
  method: PosMethod;
  label: string;
  hint: string;
  available: boolean;
  reason?: string;
}

const METHOD_META: Record<PosMethod, { label: string; hint: string; icon: typeof Nfc }> = {
  tap_to_pay: { label: "Tap to Pay", hint: "Customer taps card/phone on this phone", icon: Nfc },
  terminal: { label: "Square Terminal", hint: "Send the total to your Terminal", icon: CreditCard },
  payment_link: { label: "Payment link / QR", hint: "Customer pays on their own phone", icon: Link2 },
  cash: { label: "Cash", hint: "Record cash handed to you", icon: Banknote },
};

export function SellScreen(props: {
  products: SellProduct[];
  productsLoading?: boolean;
  cart: CartLine[];
  methods: MethodOption[];
  banner?: string | null;
  busyMethod?: PosMethod | null;
  result?: { title: string; body: string; checkoutUrl?: string | null; qrDataUrl?: string | null } | null;
  onAddProduct: (p: SellProduct, variantId?: number) => void;
  onAddCustom: (name: string, cents: number) => void;
  onSetQuantity: (key: string, quantity: number) => void;
  onRemove: (key: string) => void;
  onCheckout: (method: PosMethod) => void;
  onCancelTerminal?: () => void;
  showCancelTerminal?: boolean;
}) {
  const [search, setSearch] = useState("");
  const [openVariants, setOpenVariants] = useState<number | null>(null);
  const [customName, setCustomName] = useState("");
  const [customAmount, setCustomAmount] = useState("");
  const subtotal = props.cart.reduce((s, l) => s + l.unitCents * l.quantity, 0);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? props.products.filter((p) => p.name.toLowerCase().includes(q)) : props.products;
  }, [props.products, search]);

  const addCustom = () => {
    const cents = Math.round(Number(customAmount) * 100);
    if (!customName.trim() || !Number.isFinite(cents) || cents <= 0) {
      toast.error("Enter a name and an amount like 25 or 25.50.");
      return;
    }
    props.onAddCustom(customName.trim(), cents);
    setCustomName("");
    setCustomAmount("");
  };

  return (
    <div className="legz-page">
      <header>
        <p className="legz-eyebrow">Sell in person</p>
        <h1 className="legz-h1 legz-gradient-text mt-2">Take a payment</h1>
        <p className="legz-muted mt-2">
          Tap items to add them, then choose how the customer pays. Prices and tax are
          confirmed by the store before any charge.
        </p>
      </header>

      {props.banner && (
        <div className="legz-card" role="status">
          <p className="legz-muted">{props.banner}</p>
        </div>
      )}

      <InstallAppButton />

      <section className="legz-card" aria-labelledby="sell-items-h">
        <h2 id="sell-items-h" className="legz-h3">Items</h2>
        <div className="legz-input mt-3">
          <label htmlFor="sell-search">Find a product</label>
          <div className="relative">
            <Search className="h-5 w-5 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              id="sell-search"
              className="legz-field w-full pl-10"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search your products"
              inputMode="search"
            />
          </div>
        </div>

        {props.productsLoading ? (
          <p className="legz-muted mt-4" aria-busy="true">Loading your products…</p>
        ) : visible.length === 0 ? (
          <p className="legz-muted mt-4">
            No active products found. You can still sell a custom amount below.
          </p>
        ) : (
          <ul className="grid gap-3 mt-4 sm:grid-cols-2 lg:grid-cols-3">
            {visible.map((p) => {
              const variants = p.variants.filter((v) => v.status === "active");
              const open = openVariants === p.id;
              return (
                <li key={p.id} className="legz-option" style={{ alignItems: "stretch", flexDirection: "column" }}>
                  <button
                    type="button"
                    className="flex items-center gap-3 text-left w-full min-h-[56px]"
                    onClick={() => {
                      if (variants.length) setOpenVariants(open ? null : p.id);
                      else props.onAddProduct(p);
                    }}
                    aria-expanded={variants.length ? open : undefined}
                  >
                    {p.imageUrl ? (
                      <img
                        src={resolveAssetUrl(p.imageUrl)}
                        alt=""
                        width={48}
                        height={48}
                        className="rounded-lg object-cover shrink-0"
                        loading="lazy"
                      />
                    ) : null}
                    <span className="flex-1 min-w-0">
                      <span className="block font-semibold truncate">{p.name}</span>
                      <span className="legz-muted text-sm">
                        <MoneyText cents={p.basePriceCents} />
                        {variants.length ? " · choose size/color" : ""}
                      </span>
                    </span>
                    <Plus className="h-6 w-6 shrink-0" aria-hidden="true" />
                  </button>
                  {open && variants.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-2">
                      {variants.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          className="legz-btn legz-btn--secondary legz-btn--sm"
                          onClick={() => props.onAddProduct(p, v.id)}
                        >
                          {v.name} · <MoneyText cents={p.basePriceCents + v.priceModifierCents} />
                        </button>
                      ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="grid gap-3 mt-5 sm:grid-cols-[1fr_160px_auto] sm:items-end">
          <div className="legz-input">
            <label htmlFor="custom-name">Custom item</label>
            <input
              id="custom-name"
              className="legz-field"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder="e.g. Custom design deposit"
            />
          </div>
          <div className="legz-input">
            <label htmlFor="custom-amount">Amount ($)</label>
            <input
              id="custom-amount"
              className="legz-field"
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
              placeholder="25.00"
              inputMode="decimal"
            />
          </div>
          <button type="button" className="legz-btn legz-btn--secondary legz-btn--lg" onClick={addCustom}>
            Add custom
          </button>
        </div>
      </section>

      <section className="legz-card" aria-labelledby="sell-cart-h">
        <h2 id="sell-cart-h" className="legz-h3">This sale</h2>
        {props.cart.length === 0 ? (
          <p className="legz-muted mt-2">Nothing added yet.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {props.cart.map((l) => (
              <li key={l.key} className="legz-option flex-wrap">
                <span className="flex-1 min-w-[140px]">
                  <span className="block font-semibold truncate">{l.name}</span>
                  <span className="legz-muted text-sm">
                    <MoneyText cents={l.unitCents} /> each
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  <button
                    type="button"
                    className="legz-btn legz-btn--ghost legz-btn--icon"
                    aria-label={`One less ${l.name}`}
                    onClick={() => props.onSetQuantity(l.key, l.quantity - 1)}
                  >
                    <Minus className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <span className="legz-num font-bold w-8 text-center" aria-label={`Quantity ${l.quantity}`}>
                    {l.quantity}
                  </span>
                  <button
                    type="button"
                    className="legz-btn legz-btn--ghost legz-btn--icon"
                    aria-label={`One more ${l.name}`}
                    onClick={() => props.onSetQuantity(l.key, l.quantity + 1)}
                  >
                    <Plus className="h-5 w-5" aria-hidden="true" />
                  </button>
                  <span className="font-bold min-w-[4.5rem] text-right">
                    <MoneyText cents={l.unitCents * l.quantity} />
                  </span>
                  <button
                    type="button"
                    className="legz-btn legz-btn--ghost legz-btn--icon"
                    aria-label={`Remove ${l.name}`}
                    onClick={() => props.onRemove(l.key)}
                  >
                    <Trash2 className="h-5 w-5" aria-hidden="true" />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xl font-bold flex justify-between">
          <span>Subtotal</span>
          <MoneyText cents={subtotal} />
        </p>
        <p className="legz-muted text-sm mt-1">Tax is added by the store at checkout, if your store rules say so.</p>
      </section>

      <section className="legz-card" aria-labelledby="sell-pay-h">
        <h2 id="sell-pay-h" className="legz-h3">How are they paying?</h2>
        <div className="grid gap-3 mt-4 sm:grid-cols-2">
          {props.methods.map((m) => {
            const Icon = METHOD_META[m.method].icon;
            const busy = props.busyMethod === m.method;
            const disabled = !m.available || props.cart.length === 0 || !!props.busyMethod;
            return (
              <div key={m.method}>
                <button
                  type="button"
                  className="legz-btn legz-btn--primary legz-btn--lg w-full"
                  style={{ minHeight: 72, flexDirection: "column", gap: 2, whiteSpace: "normal", textAlign: "center" }}
                  disabled={disabled}
                  aria-busy={busy || undefined}
                  onClick={() => props.onCheckout(m.method)}
                >
                  <span className="flex items-center gap-2 text-lg font-bold">
                    <Icon className="h-6 w-6" aria-hidden="true" />
                    {busy ? "Working…" : m.label}
                  </span>
                  <span className="text-sm font-normal">{m.hint}</span>
                </button>
                {!m.available && m.reason && (
                  <p className="legz-muted text-sm mt-1">{m.reason}</p>
                )}
              </div>
            );
          })}
        </div>
        {props.showCancelTerminal && props.onCancelTerminal && (
          <button
            type="button"
            className="legz-btn legz-btn--danger legz-btn--lg w-full mt-4"
            onClick={props.onCancelTerminal}
          >
            <X className="h-5 w-5" aria-hidden="true" /> Cancel Terminal payment
          </button>
        )}
      </section>

      {props.result && (
        <section className="legz-card" role="status" aria-live="polite">
          <h2 className="legz-h3">{props.result.title}</h2>
          <p className="legz-muted mt-2">{props.result.body}</p>
          {props.result.qrDataUrl && (
            <img
              src={props.result.qrDataUrl}
              alt="QR code for the customer to scan and pay"
              width={240}
              height={240}
              className="mt-4 rounded-xl bg-white p-2 mx-auto block"
            />
          )}
          {props.result.checkoutUrl && (
            <p className="mt-3 break-all text-sm">
              <a href={props.result.checkoutUrl} target="_blank" rel="noreferrer" className="underline">
                {props.result.checkoutUrl}
              </a>
            </p>
          )}
        </section>
      )}
    </div>
  );
}

export function OwnerSell() {
  return (
    <OwnerShell>
      <OwnerSellBody />
    </OwnerShell>
  );
}

function OwnerSellBody() {
  const productsQuery = trpc.owner.products.list.useQuery(
    { status: "active", limit: 100, offset: 0 },
    { retry: false },
  );
  const statusQuery = trpc.pos.status.useQuery(undefined, { retry: false });
  const createSale = trpc.pos.createSale.useMutation();
  const confirmTap = trpc.pos.confirmTapPayment.useMutation();
  const cancelTerminal = trpc.pos.cancelTerminal.useMutation();
  const utils = trpc.useUtils();

  const [cart, setCart] = useState<CartLine[]>([]);
  const [busyMethod, setBusyMethod] = useState<PosMethod | null>(null);
  const [result, setResult] = useState<SellScreenResult>(null);
  const [awaitingOrderId, setAwaitingOrderId] = useState<number | null>(null);
  const [tapAvailable, setTapAvailable] = useState<{ available: boolean; reason?: string }>({
    available: false,
    reason: "Checking Tap to Pay on this phone…",
  });
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    let live = true;
    createTapToPayCollector()
      .availability()
      .then((a) => live && setTapAvailable(a))
      .catch(() => live && setTapAvailable({ available: false, reason: "Tap to Pay could not be checked." }));
    return () => {
      live = false;
    };
  }, []);

  const status = statusQuery.data;
  const methods: MethodOption[] = (Object.keys(METHOD_META) as PosMethod[]).map((method) => {
    const server = methodStatus(status?.methods as any, method);
    if (method === "tap_to_pay") {
      const available = server.available && tapAvailable.available;
      return {
        method,
        ...METHOD_META[method],
        available,
        reason: available ? undefined : !tapAvailable.available ? tapAvailable.reason : server.reason,
      };
    }
    return { method, ...METHOD_META[method], available: server.available, reason: server.reason };
  });

  const banner = status
    ? status.paymentsPaused
      ? "Payments are paused. Cash can still be recorded; card sales will be recorded unpaid with no charge."
      : status.mode === "demo"
        ? "Demo mode: Square is not connected for live payments yet. Card sales are recorded unpaid — no charge is made. Cash recording works."
        : status.inPersonFeeNote
    : null;

  const addProduct = (p: SellProduct, variantId?: number) => {
    const variant = p.variants.find((v) => v.id === variantId);
    const key = `p${p.id}-v${variantId ?? 0}`;
    const unitCents = p.basePriceCents + (variant?.priceModifierCents ?? 0);
    setCart((c) => {
      const existing = c.find((l) => l.key === key);
      if (existing) return c.map((l) => (l.key === key ? { ...l, quantity: l.quantity + 1 } : l));
      return [
        ...c,
        {
          key,
          productId: p.id,
          variantId,
          name: variant ? `${p.name} (${variant.name})` : p.name,
          unitCents,
          quantity: 1,
        },
      ];
    });
  };

  const stopPolling = () => {
    if (pollRef.current) window.clearInterval(pollRef.current);
    pollRef.current = null;
    setAwaitingOrderId(null);
  };

  const pollUntilPaid = (orderId: number) => {
    stopPolling();
    setAwaitingOrderId(orderId);
    pollRef.current = window.setInterval(async () => {
      try {
        const s = await utils.pos.saleStatus.fetch({ orderId });
        if (s.paymentStatus === "paid") {
          stopPolling();
          setCart([]);
          setResult({ title: "Paid ✓", body: `Sale ${s.orderNumber} is paid. Thank you!` });
          toast.success("Payment confirmed by Square.");
        } else if (s.terminalStatus === "CANCELED") {
          stopPolling();
          setResult({
            title: "Terminal payment cancelled",
            body: "No charge was made. You can collect another way — the items are still in this sale.",
          });
        }
      } catch {
        /* keep polling; webhook is the other signal */
      }
    }, 3000);
  };

  useEffect(() => () => stopPolling(), []);

  const checkout = async (method: PosMethod) => {
    setBusyMethod(method);
    setResult(null);
    try {
      const sale = await createSale.mutateAsync({
        method,
        lines: cart.map((l) => ({
          productId: l.productId,
          variantId: l.variantId,
          customName: l.customName,
          customUnitCents: l.customUnitCents,
          quantity: l.quantity,
        })),
      });

      if (method === "cash" || sale.paymentStatus === "paid") {
        setCart([]);
        setResult({ title: "Done ✓", body: sale.message });
        return;
      }
      if (sale.mode === "demo") {
        setResult({ title: "Recorded — no charge", body: sale.message });
        return;
      }
      if (method === "payment_link" && sale.checkoutUrl) {
        const qrDataUrl = await QRCode.toDataURL(sale.checkoutUrl, { width: 480, margin: 2 }).catch(() => null);
        setResult({
          title: "Customer pays here",
          body: sale.message,
          checkoutUrl: sale.checkoutUrl,
          qrDataUrl,
        });
        pollUntilPaid(sale.orderId);
        return;
      }
      if (method === "terminal") {
        setResult({ title: "Sent to Terminal", body: sale.message });
        pollUntilPaid(sale.orderId);
        return;
      }
      if (method === "tap_to_pay") {
        const outcome = await createTapToPayCollector().collect({
          orderId: sale.orderId,
          orderNumber: sale.orderNumber,
          totalCents: sale.totalCents,
        });
        if (outcome.status === "paid" && outcome.paymentId) {
          const confirmed = await confirmTap.mutateAsync({
            orderId: sale.orderId,
            paymentId: outcome.paymentId,
          });
          if (confirmed.paymentStatus === "paid") {
            setCart([]);
            setResult({ title: "Paid ✓", body: `Sale ${sale.orderNumber} is paid and verified with Square.` });
          } else {
            setResult({
              title: "Tap taken — verifying",
              body: "Square has the payment; this screen will update when it confirms. Do not tap again.",
            });
            pollUntilPaid(sale.orderId);
          }
        } else if (outcome.status === "cancelled") {
          setResult({ title: "Tap cancelled", body: outcome.reason ?? "No charge was made." });
        } else {
          setResult({
            title: "Tap did not complete",
            body:
              outcome.status === "unavailable" || outcome.status === "failed"
                ? outcome.reason
                : "No charge was confirmed. You can try another way to pay.",
          });
        }
      }
    } catch (e: any) {
      toast.error(e?.message ? String(e.message) : "That sale didn't go through. Nothing was charged.");
      setResult({
        title: "Sale didn't go through",
        body: e?.message ? String(e.message) : "Nothing was charged. Try again.",
      });
    } finally {
      setBusyMethod(null);
    }
  };

  return (
    <SellScreen
      products={(productsQuery.data?.products ?? []) as SellProduct[]}
      productsLoading={productsQuery.isLoading}
      cart={cart}
      methods={methods}
      banner={banner}
      busyMethod={busyMethod}
      result={result}
      onAddProduct={addProduct}
      onAddCustom={(name, cents) =>
        setCart((c) => [
          ...c,
          {
            key: `custom-${Date.now()}-${c.length}`,
            customName: name,
            customUnitCents: cents,
            name,
            unitCents: cents,
            quantity: 1,
          },
        ])
      }
      onSetQuantity={(key, quantity) =>
        setCart((c) =>
          quantity <= 0
            ? c.filter((l) => l.key !== key)
            : c.map((l) => (l.key === key ? { ...l, quantity: Math.min(999, quantity) } : l)),
        )
      }
      onRemove={(key) => setCart((c) => c.filter((l) => l.key !== key))}
      onCheckout={(m) => void checkout(m)}
      showCancelTerminal={awaitingOrderId !== null}
      onCancelTerminal={() => {
        if (!awaitingOrderId) return;
        void cancelTerminal
          .mutateAsync({ orderId: awaitingOrderId })
          .then(() => {
            stopPolling();
            setResult({ title: "Terminal payment cancelled", body: "No charge was made." });
          })
          .catch((e: any) => toast.error(e?.message ?? "Could not cancel the Terminal payment."));
      }}
    />
  );
}

type SellScreenResult = {
  title: string;
  body: string;
  checkoutUrl?: string | null;
  qrDataUrl?: string | null;
} | null;

export default OwnerSell;

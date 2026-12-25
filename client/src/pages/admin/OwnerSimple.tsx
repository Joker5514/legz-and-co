import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useRoute } from "wouter";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { OwnerShell } from "@/components/legz/OwnerShell";
import { MoneyText } from "@/components/legz/MoneyText";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { customizationSummary, dollarsToCents, fulfillmentOf, nextStep, ownerHomeState } from "../storefront";

/**
 * Owner Simple Mode (Heather, management_admin): plain English, big buttons,
 * no API keys / DNS / webhooks / env names anywhere. Tech/Admin links render
 * only for super_admin (Randy); the server enforces the same split.
 */
const errToast = (e: any, fallback: string) =>
  toast.error(e?.message ? String(e.message) : fallback);

function useIsSuper() {
  const { user } = useAuth();
  return (user as any)?.role === "super_admin";
}

/* ------------------------------- Home ------------------------------- */
export function OwnerHome() {
  return <OwnerShell><OwnerHomeBody /></OwnerShell>;
}
function OwnerHomeBody() {
  const utils = trpc.useUtils();
  const summary = trpc.owner.summary.useQuery(undefined, { retry: false });
  const pause = trpc.owner.publish.pause.useMutation();
  const resume = trpc.owner.publish.resume.useMutation();
  const isSuper = useIsSuper();
  const s = summary.data;
  const home = ownerHomeState(s as any);
  const busy = pause.isPending || resume.isPending;

  const toggleSales = async () => {
    try {
      if (home.canPause) { await pause.mutateAsync({ reason: "Paused from owner home" }); toast.success("Sales paused. Customers can look, but can't check out."); }
      else if (home.canResume) { await resume.mutateAsync({ reason: "Resumed from owner home" }); toast.success("Sales are open again."); }
      await Promise.all([utils.owner.summary.invalidate(), utils.owner.publish.status.invalidate(), utils.owner.storeStatus.invalidate()]);
    } catch (e) { errToast(e, "That didn't work. Nothing was changed — try again."); }
  };

  return (
    <div className="legz-page">
      <header>
        <p className="legz-eyebrow">Your store</p>
        <h1 className="legz-h1 legz-gradient-text mt-2">{home.headline}</h1>
      </header>

      {summary.isLoading ? (
        <div className="space-y-3 mt-6" aria-busy="true" aria-label="Loading your store">
          {[0, 1, 2].map((i) => <div key={i} className="legz-skel h-20" />)}
        </div>
      ) : summary.error && !s ? (
        <div className="legz-card mt-6">
          <ErrorState title="We couldn't load your store"
            body={summary.error.data?.code === "FORBIDDEN" ? "This page is for the store owner account." : "Nothing was changed. Check your connection and try again."}
            onRetry={() => void summary.refetch()} retrying={summary.isFetching} />
        </div>
      ) : s ? (
        <>
          <section className="grid gap-4 mt-6 sm:grid-cols-3" aria-label="Today at a glance">
            <div className="legz-card">
              <p className="legz-eyebrow">New orders</p>
              <p className="text-4xl font-bold legz-num mt-2">{s.newOrders}</p>
              <Link href="/admin/orders" className="legz-btn legz-btn--secondary legz-btn--sm mt-3">See orders</Link>
            </div>
            <div className="legz-card">
              <p className="legz-eyebrow">Money today</p>
              <p className="text-4xl font-bold mt-2"><MoneyText cents={s.moneyTodayCents} /></p>
              <p className="text-sm legz-muted mt-2">{s.ordersToday} order{s.ordersToday === 1 ? "" : "s"} today · paid through Square</p>
            </div>
            <div className="legz-card">
              <p className="legz-eyebrow">Products showing</p>
              <p className="text-4xl font-bold legz-num mt-2">{s.activeProductCount}</p>
              <p className="text-sm legz-muted mt-2">{s.productCount} total in your catalog</p>
            </div>
          </section>

          <section className="legz-card mt-6" aria-labelledby="attention-h">
            <h2 id="attention-h" className="legz-h3">Needs attention</h2>
            {home.attention.length === 0 ? (
              <p className="legz-muted mt-2">Nothing needs you right now. You're all caught up.</p>
            ) : (
              <ul className="mt-3 space-y-2">
                {home.attention.map((m, i) => (
                  <li key={i} className="legz-option"><span>{m}</span></li>
                ))}
              </ul>
            )}
            {s.nextActions.length > 0 && (
              <p className="text-sm legz-muted mt-3">Next: {s.nextActions.join(" · ")}</p>
            )}
          </section>

          <nav className="grid gap-3 mt-6 sm:grid-cols-2" aria-label="Owner actions">
            <Link href="/owner/products#add" className="legz-btn legz-btn--primary legz-btn--lg">Add product</Link>
            <Link href="/owner/products" className="legz-btn legz-btn--secondary legz-btn--lg">Change price</Link>
            <button type="button" className="legz-btn legz-btn--secondary legz-btn--lg"
              disabled={busy || (!home.canPause && !home.canResume)} aria-busy={busy || undefined}
              onClick={() => void toggleSales()}>
              {busy ? "Working…" : home.canResume ? "Resume sales" : "Pause sales"}
            </button>
            <Link href="/admin/orders" className="legz-btn legz-btn--secondary legz-btn--lg">Message customer</Link>
            <Link href="/admin/orders" className="legz-btn legz-btn--secondary legz-btn--lg">Refund</Link>
            <Link href="/owner/switch" className="legz-btn legz-btn--secondary legz-btn--lg">Switch my store over</Link>
            <Link href="/owner/appearance" className="legz-btn legz-btn--secondary legz-btn--lg">Store look (fonts & colours)</Link>
          </nav>
          {!home.canPause && !home.canResume && (
            <p className="text-sm legz-muted mt-3">Pause sales opens up after your store is published. Use “Switch my store over” to finish setting up.</p>
          )}

          {s.recentOrders.length > 0 && (
            <section className="legz-card mt-6" aria-labelledby="recent-h">
              <h2 id="recent-h" className="legz-h3">Recent orders</h2>
              <ul className="mt-3 divide-y" style={{ borderColor: "var(--line-700)" }}>
                {s.recentOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap items-center gap-3 py-3">
                    <span className="font-semibold">{o.orderNumber}</span>
                    <span className="legz-muted text-sm">{o.paymentStatus === "paid" ? "Paid" : o.paymentStatus ?? "Not paid"} · {o.status ?? ""}</span>
                    <span className="ml-auto font-semibold"><MoneyText cents={o.totalCents} /></span>
                    <Link href={"/owner/orders/" + o.id} className="legz-btn legz-btn--secondary legz-btn--sm">
                      Make sheet<span className="sr-only"> for order {o.orderNumber}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {isSuper && (
            <section className="legz-card mt-6" aria-labelledby="tech-h">
              <h2 id="tech-h" className="legz-h3">Tech / Admin (Randy only)</h2>
              <div className="flex flex-wrap gap-3 mt-3">
                <Link href="/admin/command-center" className="legz-btn legz-btn--ghost legz-btn--sm">Command center</Link>
                <Link href="/admin/kill-switches" className="legz-btn legz-btn--ghost legz-btn--sm">Payment switches</Link>
                <Link href="/admin/audit-logs" className="legz-btn legz-btn--ghost legz-btn--sm">Audit logs</Link>
              </div>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}

/* ---------------------------- Products ------------------------------ */
export function OwnerProducts() {
  return <OwnerShell><OwnerProductsBody /></OwnerShell>;
}
function OwnerProductsBody() {
  const utils = trpc.useUtils();
  const list = trpc.owner.products.list.useQuery({ limit: 100, offset: 0 }, { retry: false });
  const create = trpc.owner.products.create.useMutation();
  const update = trpc.owner.products.update.useMutation();
  const archive = trpc.owner.products.archive.useMutation();
  const restore = trpc.owner.products.restore.useMutation();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const [customizable, setCustomizable] = useState(true);
  const [prices, setPrices] = useState<Record<number, string>>({});
  const busy = create.isPending || update.isPending || archive.isPending || restore.isPending;
  const refresh = () => Promise.all([utils.owner.products.list.invalidate(), utils.owner.summary.invalidate()]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    const cents = dollarsToCents(price);
    if (!name.trim()) { toast.error("Give the product a name first."); return; }
    if (cents === null || cents <= 0) { toast.error("Enter a price like 24.99."); return; }
    try {
      await create.mutateAsync({
        name: name.trim(), basePriceCents: cents,
        category: category.trim() || undefined, isCustomizable: customizable, status: "inactive",
      });
      toast.success("Product added as a draft. Turn it on below when you're ready for customers to see it.");
      setName(""); setPrice(""); setCategory("");
      await refresh();
    } catch (err) { errToast(err, "Couldn't add that product. Nothing was saved."); }
  };
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); await refresh(); }
    catch (err) { errToast(err, "That didn't work. Nothing was changed."); }
  };

  return (
    <div className="legz-page">
      <header>
        <p className="legz-eyebrow">Your store</p>
        <h1 className="legz-h1 legz-gradient-text mt-2">Products &amp; prices</h1>
        <p className="legz-muted mt-2">Add a product, change a price, or hide one from customers. New products start hidden until you turn them on.</p>
      </header>

      <form id="add" onSubmit={add} className="legz-card mt-6 flex flex-col gap-4" aria-labelledby="add-h">
        <h2 id="add-h" className="legz-h3">Add product</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="legz-input">
            <label htmlFor="op-name">Product name</label>
            <input id="op-name" className="legz-field" value={name} maxLength={255}
              onChange={(e) => setName(e.target.value)} autoComplete="off" />
          </div>
          <div className="legz-input">
            <label htmlFor="op-price">Price (dollars)</label>
            <input id="op-price" className="legz-field" value={price} inputMode="decimal"
              placeholder="24.99" onChange={(e) => setPrice(e.target.value)} autoComplete="off" />
          </div>
          <div className="legz-input">
            <label htmlFor="op-cat">Category <span className="legz-faint font-normal">(optional)</span></label>
            <input id="op-cat" className="legz-field" value={category} maxLength={100}
              onChange={(e) => setCategory(e.target.value)} autoComplete="off" />
          </div>
          <label className="flex items-center gap-3 min-h-11">
            <input type="checkbox" className="h-5 w-5" checked={customizable}
              onChange={(e) => setCustomizable(e.target.checked)} />
            Customers can personalize this (add a name)
          </label>
        </div>
        <button type="submit" className="legz-btn legz-btn--primary legz-btn--lg" disabled={busy} aria-busy={create.isPending || undefined}>
          {create.isPending ? "Adding…" : "Add product"}
        </button>
      </form>

      <section className="legz-card mt-6" aria-labelledby="list-h">
        <h2 id="list-h" className="legz-h3">Your products</h2>
        {list.isLoading ? (
          <div className="space-y-3 mt-4" aria-busy="true" aria-label="Loading products">{[0, 1].map((i) => <div key={i} className="legz-skel h-16" />)}</div>
        ) : list.error && !list.data ? (
          <ErrorState title="Couldn't load your products" body="Nothing was changed." onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : !list.data || list.data.products.length === 0 ? (
          <EmptyState title="No products yet" body="Add your first product above, or import them from Square in “Switch my store over.”" />
        ) : (
          <ul className="mt-4 space-y-4">
            {list.data.products.map((p) => (
              <li key={p.id} className="legz-option flex-wrap">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{p.name}</p>
                  <p className="text-sm legz-muted">
                    <MoneyText cents={p.basePriceCents} /> · {p.status === "active" ? "Showing to customers" : p.status === "archived" ? "Hidden (archived)" : "Hidden draft"}
                    {p.variants.length ? " · " + p.variants.length + " option" + (p.variants.length === 1 ? "" : "s") : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <div className="legz-input">
                    <label htmlFor={"price-" + p.id} className="text-sm">New price ($)</label>
                    <input id={"price-" + p.id} className="legz-field" style={{ width: 110 }} inputMode="decimal"
                      value={prices[p.id] ?? ""} placeholder={(p.basePriceCents / 100).toFixed(2)}
                      onChange={(e) => setPrices((v) => ({ ...v, [p.id]: e.target.value }))} />
                  </div>
                  <button type="button" className="legz-btn legz-btn--secondary legz-btn--sm" disabled={busy}
                    onClick={() => {
                      const cents = dollarsToCents(prices[p.id] ?? "");
                      if (cents === null || cents <= 0) { toast.error("Enter a price like 24.99 first."); return; }
                      void act(() => update.mutateAsync({ id: p.id, basePriceCents: cents }), "Price changed for " + p.name + ".");
                    }}>Change price</button>
                  {p.status === "active" ? (
                    <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm" disabled={busy}
                      onClick={() => void act(() => archive.mutateAsync({ id: p.id }), p.name + " is hidden from customers.")}>Hide</button>
                  ) : (
                    <button type="button" className="legz-btn legz-btn--primary legz-btn--sm" disabled={busy}
                      onClick={() => void act(() => restore.mutateAsync({ id: p.id, status: "active" }), p.name + " is showing to customers.")}>Show to customers</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-4"><Link href="/owner" className="legz-btn legz-btn--ghost legz-btn--sm">Back to your store home</Link></p>
    </div>
  );
}

/* ----------------------------- Switch ------------------------------- */
export function OwnerSwitch() {
  return <OwnerShell><OwnerSwitchBody /></OwnerShell>;
}
function OwnerSwitchBody() {
  const utils = trpc.useUtils();
  const [, navigate] = useLocation();
  const status = trpc.squareConnect.status.useQuery(undefined, { retry: false });
  const readiness = trpc.squareConnect.readiness.useQuery(undefined, { retry: false });
  const settings = trpc.owner.settings.get.useQuery(undefined, { retry: false });
  const publishStatus = trpc.owner.publish.status.useQuery(undefined, { retry: false });
  const locations = trpc.squareConnect.locations.useQuery(undefined, { retry: false, enabled: !!status.data?.connected });
  const preview = trpc.squareConnect.importPreview.useQuery(undefined, {
    retry: false, enabled: !!status.data?.connected && !!status.data?.locationId,
  });
  const authorize = trpc.squareConnect.authorizeUrl.useMutation();
  const complete = trpc.squareConnect.completeOAuth.useMutation();
  const selectLocation = trpc.squareConnect.selectLocation.useMutation();
  const importApply = trpc.squareConnect.importApply.useMutation();
  const updateSettings = trpc.owner.settings.update.useMutation();
  const publishPreview = trpc.owner.publish.preview.useMutation();
  const publish = trpc.owner.publish.publish.useMutation();
  const pause = trpc.owner.publish.pause.useMutation();
  const rollback = trpc.owner.publish.rollback.useMutation();
  const [approved, setApproved] = useState<Record<string, boolean>>({});
  const [form, setForm] = useState<Record<string, string>>({});
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const oauthDone = useRef(false);

  // Square sends Heather back here with ?code&state after she signs in.
  useEffect(() => {
    if (oauthDone.current) return;
    const q = new URLSearchParams(window.location.search);
    const code = q.get("code"); const state = q.get("state");
    if (!code || !state) return;
    oauthDone.current = true;
    complete.mutateAsync({ code, state })
      .then(async () => {
        toast.success("Square is connected.");
        window.history.replaceState(null, "", "/owner/switch");
        await Promise.all([utils.squareConnect.status.invalidate(), utils.squareConnect.readiness.invalidate()]);
      })
      .catch((e) => errToast(e, "Square sign-in didn't finish. Tap Connect Square and try again."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const s = settings.data?.settings;
    if (!s) return;
    setForm({
      contactPhone: s.contactPhone ?? "", contactEmail: s.contactEmail ?? "",
      pickupLocation: s.pickup.location ?? "", pickupHours: s.pickup.hours ?? "",
      deliveryArea: s.delivery.area ?? "",
      deliveryFee: s.delivery.feeCents != null ? (s.delivery.feeCents / 100).toFixed(2) : "",
      shippingFee: s.shipping.feeCents != null ? (s.shipping.feeCents / 100).toFixed(2) : "",
      taxPercent: s.taxRateBps != null ? String(s.taxRateBps / 100) : "",
      turnaround: s.turnaround ?? "",
      alertEmail: s.ownerAlerts.email ?? "", alertPhone: s.ownerAlerts.phone ?? "",
      nameAddOnFee: s.personalization?.nameAddOnFeeCents != null
        ? (s.personalization.nameAddOnFeeCents / 100).toFixed(2) : "",
    });
    setChecks({ pickup: s.pickup.enabled, delivery: s.delivery.enabled, shipping: s.shipping.enabled });
  }, [settings.data]);

  const refreshAll = () => Promise.all([
    utils.squareConnect.status.invalidate(), utils.squareConnect.readiness.invalidate(),
    utils.owner.settings.get.invalidate(), utils.owner.publish.status.invalidate(),
    utils.owner.summary.invalidate(), utils.owner.storeStatus.invalidate(),
  ]);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); await refreshAll(); }
    catch (e) { errToast(e, "That step didn't finish. Nothing was changed — check the message and try again."); }
  };
  const field = (key: string, label: string, opts: { type?: string; inputMode?: any; placeholder?: string } = {}) => (
    <div className="legz-input">
      <label htmlFor={"sw-" + key}>{label}</label>
      <input id={"sw-" + key} className="legz-field" type={opts.type ?? "text"} inputMode={opts.inputMode}
        placeholder={opts.placeholder} value={form[key] ?? ""}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} autoComplete="off" />
    </div>
  );
  const check = (key: string, label: string) => (
    <label className="flex items-center gap-3 min-h-11 font-semibold">
      <input type="checkbox" className="h-5 w-5" checked={!!checks[key]}
        onChange={(e) => setChecks((c) => ({ ...c, [key]: e.target.checked }))} /> {label}
    </label>
  );

  const saveRules = async (confirm: boolean) => {
    const fee = (v: string) => (v.trim() ? dollarsToCents(v) : null);
    const tax = form.taxPercent?.trim() ? Math.round(Number(form.taxPercent) * 100) : null;
    if (tax !== null && (!Number.isFinite(tax) || tax < 0 || tax > 3000)) { toast.error("Enter the tax percent like 9 for 9%."); return; }
    await run(() => updateSettings.mutateAsync({
      confirmStoreRules: confirm,
      patch: {
        contactPhone: form.contactPhone?.trim() || null,
        contactEmail: form.contactEmail?.trim() || null,
        pickup: { enabled: !!checks.pickup, location: form.pickupLocation?.trim() || null, hours: form.pickupHours?.trim() || null },
        delivery: { enabled: !!checks.delivery, area: form.deliveryArea?.trim() || null, feeCents: fee(form.deliveryFee ?? "") },
        shipping: { enabled: !!checks.shipping, feeCents: fee(form.shippingFee ?? "") },
        taxRateBps: tax,
        turnaround: form.turnaround?.trim() || null,
        ownerAlerts: { email: form.alertEmail?.trim() || null, phone: form.alertPhone?.trim() || null },
        personalization: { nameAddOnFeeCents: fee(form.nameAddOnFee ?? "") },
      },
    }), confirm ? "Store rules confirmed." : "Saved. Confirm the rules when everything looks right.");
  };

  const items = preview.data?.items ?? [];
  const approvedIds = items.filter((i: any) => approved[i.draft.squareItemId]).map((i: any) => i.draft.squareItemId);
  const pub = publishStatus.data;
  const step = (n: number, title: string, children: React.ReactNode) => (
    <section className="legz-card mt-6" aria-labelledby={"step-" + n}>
      <h2 id={"step-" + n} className="legz-h3">Step {n}: {title}</h2>
      <div className="mt-3 flex flex-col gap-3">{children}</div>
    </section>
  );

  return (
    <div className="legz-page">
      <header>
        <p className="legz-eyebrow">Your store</p>
        <h1 className="legz-h1 legz-gradient-text mt-2">Switch my store over</h1>
        <p className="legz-muted mt-2">Five plain steps. Your old Square site stays up until you publish here, and Square keeps handling your money and payouts.</p>
      </header>

      {step(1, "Connect Square", status.isLoading ? <p aria-busy="true">Checking…</p> : status.error && !status.data ? (
        <ErrorState title="Couldn't check Square" body="Nothing was changed." onRetry={() => void status.refetch()} retrying={status.isFetching} />
      ) : status.data?.connected ? (
        <>
          <p><span className="legz-badge legz-badge--ok">Connected</span>{" "}
            {status.data.locationName ? "Location: " + status.data.locationName : "Pick the location that receives your payouts below."}</p>
          {locations.data && locations.data.locations.length > 0 && (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Choose your Square location">
              {locations.data.locations.map((l: any) => (
                <button key={l.id} type="button" className="legz-btn legz-btn--secondary legz-btn--sm"
                  disabled={selectLocation.isPending}
                  onClick={() => void run(() => selectLocation.mutateAsync({ locationId: l.id }), "Location saved: " + (l.name ?? l.id))}>
                  {l.name ?? "Location"}
                </button>
              ))}
            </div>
          )}
          {locations.error && <p className="text-sm" role="alert">Couldn't load your Square locations. Try again in a moment.</p>}
        </>
      ) : (
        <>
          <p className="legz-muted">Tap below and sign in to the Square account you already use. You never type any keys or codes here.</p>
          {!status.data?.configured && (
            <p className="legz-option" role="status">Randy still needs to finish the Square app setup before this button can work. Nothing is wrong with your account.</p>
          )}
          <button type="button" className="legz-btn legz-btn--primary legz-btn--lg"
            disabled={authorize.isPending || !status.data?.configured} aria-busy={authorize.isPending || undefined}
            onClick={() => void (async () => {
              try {
                const r = await authorize.mutateAsync();
                window.location.href = r.authorizeUrl;
              } catch (e) { errToast(e, "Couldn't start Square sign-in. Try again."); }
            })()}>
            {authorize.isPending ? "Opening Square…" : !status.data?.configured ? "Connect Square — not ready yet" : "Connect Square"}
          </button>
        </>
      ))}

      {step(2, "Import my products", !status.data?.connected || !status.data?.locationId ? (
        <p className="legz-muted">Connect Square and pick your location first — then your products, photos, prices, sizes and colors show up here for your OK.</p>
      ) : preview.isLoading ? <p aria-busy="true">Looking at your Square products…</p>
        : preview.error && !preview.data ? (
          <ErrorState title="Couldn't look at your Square products" body="Nothing was imported or changed." onRetry={() => void preview.refetch()} retrying={preview.isFetching} />
        ) : items.length === 0 ? (
          <EmptyState title="No Square products found" body="Add products by hand on the Products page instead." />
        ) : (
          <>
            <p className="legz-muted">
              {preview.data!.counts.create} new · {preview.data!.counts.update} changed · {preview.data!.counts.unchanged} already match · {preview.data!.counts.conflict} need a careful look.
              Tick what to bring over — nothing moves until you tap Import.
            </p>
            <ul className="space-y-2">
              {items.map((i: any) => (
                <li key={i.draft.squareItemId} className="legz-option flex-wrap">
                  <label className="flex items-center gap-3 min-h-11 flex-1 min-w-0">
                    <input type="checkbox" className="h-5 w-5" checked={!!approved[i.draft.squareItemId]}
                      onChange={(e) => setApproved((a) => ({ ...a, [i.draft.squareItemId]: e.target.checked }))} />
                    <span><strong>{i.draft.name}</strong> <span className="legz-muted">— {i.action}: {i.reason}</span></span>
                  </label>
                  <MoneyText cents={i.draft.basePriceCents} />
                </li>
              ))}
            </ul>
            <button type="button" className="legz-btn legz-btn--primary legz-btn--lg"
              disabled={!approvedIds.length || importApply.isPending} aria-busy={importApply.isPending || undefined}
              onClick={() => void run(
                () => importApply.mutateAsync({ confirm: true, approvedSquareItemIds: approvedIds }),
                "Products imported. Check them on the Products page before publishing.")}>
              {importApply.isPending ? "Importing…" : "Import " + approvedIds.length + " ticked product" + (approvedIds.length === 1 ? "" : "s")}
            </button>
          </>
        ))}

      {step(3, "Confirm how customers get their order", settings.isLoading ? <p aria-busy="true">Loading your store rules…</p> : (
        <>
          {(settings.data?.blockers ?? []).length > 0 && (
            <div className="legz-option" role="status">
              <span>Still needed: {(settings.data?.blockers ?? []).join(" ")}</span>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("contactPhone", "Customer contact phone", { type: "tel", inputMode: "tel" })}
            {field("contactEmail", "Customer contact email", { type: "email", inputMode: "email" })}
          </div>
          {check("pickup", "Offer pickup")}
          {!!checks.pickup && <div className="grid gap-4 sm:grid-cols-2">{field("pickupLocation", "Pickup location")}{field("pickupHours", "Pickup hours")}</div>}
          {check("delivery", "Offer local delivery")}
          {!!checks.delivery && <div className="grid gap-4 sm:grid-cols-2">{field("deliveryArea", "Delivery area")}{field("deliveryFee", "Delivery fee ($)", { inputMode: "decimal", placeholder: "5.00" })}</div>}
          {check("shipping", "Offer shipping")}
          {!!checks.shipping && field("shippingFee", "Shipping fee ($)", { inputMode: "decimal", placeholder: "6.95" })}
          <div className="grid gap-4 sm:grid-cols-2">
            {field("taxPercent", "Tax percent (9 means 9%)", { inputMode: "decimal" })}
            {field("turnaround", "Turnaround customers should expect", { placeholder: "e.g. Made to order in 3-5 days" })}
            {field("alertEmail", "Email for new-order alerts", { type: "email", inputMode: "email" })}
            {field("alertPhone", "Phone for new-order alerts", { type: "tel", inputMode: "tel" })}
            {field("nameAddOnFee", "Paid name add-on fee per item ($)", { inputMode: "decimal", placeholder: "5.00" })}
          </div>
          <p className="text-sm legz-muted">These fees and tax are what checkout charges — the server prices every order from these rules. Leave the name add-on fee blank to keep the paid name add-on unavailable; customers who pick it will be told plainly instead of being charged $0.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="legz-btn legz-btn--secondary legz-btn--lg" disabled={updateSettings.isPending}
              onClick={() => void saveRules(false)}>Save</button>
            <button type="button" className="legz-btn legz-btn--primary legz-btn--lg" disabled={updateSettings.isPending}
              onClick={() => void saveRules(true)}>Confirm these rules</button>
          </div>
          {settings.data?.settings.storeRulesConfirmed && <p><span className="legz-badge legz-badge--ok">Rules confirmed</span></p>}
        </>
      ))}

      {step(4, "Preview & test order", (
        <>
          {readiness.data && (
            <ul className="space-y-2">
              {readiness.data.steps.map((s: any) => (
                <li key={s.id} className="legz-option">
                  <span>{s.done ? "✓ " : "○ "}<strong>{s.label}</strong> <span className="legz-muted">— {s.detail}</span></span>
                </li>
              ))}
            </ul>
          )}
          <p className="legz-muted">Preview puts the store in preview (customers still can't pay). Then place a real test order yourself and refund it before publishing — that part is not verified until you actually do it.</p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="legz-btn legz-btn--secondary legz-btn--lg" disabled={publishPreview.isPending}
              onClick={() => void run(() => publishPreview.mutateAsync({ reason: "Owner preview" }), "Preview is on. Look at your store, then come back here.")}>
              Preview my store</button>
            <Link href="/products" className="legz-btn legz-btn--ghost legz-btn--lg">Look at the storefront</Link>
          </div>
        </>
      ))}

      {step(5, "Publish my new store", (
        <>
          <p className="legz-muted">
            Store is: <strong>{pub?.state ?? "…"}</strong>
            {pub?.salesPaused ? " (sales paused)" : ""}. Publishing needs confirmed rules and at least one product showing.
            Your old Square site stays up until you point people here.
          </p>
          <div className="flex flex-wrap gap-3">
            <button type="button" className="legz-btn legz-btn--primary legz-btn--lg" disabled={publish.isPending}
              onClick={() => void run(() => publish.mutateAsync({ reason: "Owner publish" }), "Your new store is published!")}>
              {publish.isPending ? "Publishing…" : "Publish my new store"}</button>
            <button type="button" className="legz-btn legz-btn--secondary legz-btn--lg" disabled={pause.isPending}
              onClick={() => void run(() => pause.mutateAsync({ reason: "Owner pause" }), "Sales paused. Your old site can take over again.")}>
              Pause sales</button>
            <button type="button" className="legz-btn legz-btn--ghost legz-btn--lg" disabled={rollback.isPending}
              onClick={() => void run(() => rollback.mutateAsync({ reason: "Owner rollback" }), "Rolled back to the previous store version. Orders and payments were not touched.")}>
              Undo last publish (rollback)</button>
          </div>
          <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm self-start" onClick={() => navigate("/owner")}>
            Back to your store home</button>
        </>
      ))}
    </div>
  );
}

/* --------------------------- Make sheet ----------------------------- */
export function OwnerMakeSheet() {
  return <OwnerShell><OwnerMakeSheetBody /></OwnerShell>;
}
function OwnerMakeSheetBody() {
  const [, params] = useRoute("/owner/orders/:orderId");
  const id = params?.orderId ? parseInt(params.orderId, 10) : 0;
  const detail = trpc.admin.orders.get.useQuery({ id }, { enabled: id > 0, retry: false });
  const updateStatus = trpc.admin.orders.updateStatus.useMutation();
  const d = detail.data;
  const stepInfo = d ? nextStep(d.order.status, d.order.paymentStatus) : null;
  const phone = d?.shippingAddress?.phone ?? d?.customer?.phone ?? null;
  const email = d?.order.contactEmail ?? d?.customer?.email ?? null;
  const fulfillment = d?.items.map((i: any) => fulfillmentOf(i.customizationData)).find(Boolean) ?? null;

  return (
    <div className="legz-page">
      <header>
        <p className="legz-eyebrow">Make sheet</p>
        <h1 className="legz-h1 legz-gradient-text mt-2">{d?.order.orderNumber ?? "Order"}</h1>
      </header>
      {detail.isLoading ? (
        <div className="space-y-3 mt-6" aria-busy="true" aria-label="Loading order">{[0, 1].map((i) => <div key={i} className="legz-skel h-20" />)}</div>
      ) : detail.error && !d ? (
        <div className="legz-card mt-6">
          <ErrorState title="Couldn't load this order" body="Nothing was changed." onRetry={() => void detail.refetch()} retrying={detail.isFetching} />
        </div>
      ) : !d ? (
        <div className="legz-card mt-6"><EmptyState headingLevel={2} title="Order not found" /></div>
      ) : (
        <>
          <section className="legz-card mt-6" aria-labelledby="make-h">
            <h2 id="make-h" className="legz-h3">What to make</h2>
            <ul className="mt-3 space-y-3">
              {d.items.map((i: any) => (
                <li key={i.id} className="legz-option flex-wrap">
                  <div>
                    <p className="font-semibold">{i.quantity} × {i.productName ?? "Product " + i.productId}
                      {i.variantName ? " (" + i.variantName + ")" : ""}</p>
                    {customizationSummary(i.customizationData).length > 0 ? (
                      <p className="text-sm legz-muted">{customizationSummary(i.customizationData).join(" · ")}</p>
                    ) : (
                      <p className="text-sm legz-muted">No size/color/name details were saved on this line — check with the customer before making it.</p>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-2 text-sm">
              <div className="flex gap-2"><dt className="legz-muted">Get it by:</dt>
                <dd>{fulfillment ?? (d.shippingAddress ? "Shipping address on file (no pickup/delivery choice was saved)" : "Not saved on this order")}</dd></div>
              <div className="flex gap-2"><dt className="legz-muted">Customer:</dt>
                <dd>{d.customer?.name ?? d.shippingAddress?.fullName ?? "—"}</dd></div>
              <div className="flex gap-2"><dt className="legz-muted">Phone:</dt><dd>{phone ?? "No phone on file"}</dd></div>
              <div className="flex gap-2"><dt className="legz-muted">Paid:</dt>
                <dd>{d.order.paymentStatus === "paid" ? "Paid ✓" : (d.order.paymentStatus ?? "Not paid") + " — don't make it until it's paid"}</dd></div>
              <div className="flex gap-2"><dt className="legz-muted">Stage:</dt><dd>{d.order.status ?? "pending"}</dd></div>
            </dl>
            <div className="flex flex-wrap gap-3 mt-5">
              {stepInfo ? (
                <button type="button" className="legz-btn legz-btn--primary legz-btn--lg" disabled={updateStatus.isPending}
                  aria-busy={updateStatus.isPending || undefined}
                  onClick={() => void (async () => {
                    try {
                      await updateStatus.mutateAsync({ id, status: stepInfo.to as any });
                      toast.success("Order marked: " + stepInfo.label + ".");
                      await detail.refetch();
                    } catch (e) { errToast(e, "Couldn't update this order. Nothing was changed."); }
                  })()}>
                  {updateStatus.isPending ? "Working…" : stepInfo.label}
                </button>
              ) : (
                <p className="legz-muted">{d.order.status === "delivered" ? "Completed ✓" : "No next step until this order is paid."}</p>
              )}
              {phone && <a className="legz-btn legz-btn--secondary legz-btn--lg" href={"tel:" + phone}>Call customer</a>}
              {email && <a className="legz-btn legz-btn--secondary legz-btn--lg" href={"mailto:" + email + "?subject=" + encodeURIComponent("Your Legz & Co. order " + d.order.orderNumber)}>Message customer</a>}
              <Link href="/admin/orders" className="legz-btn legz-btn--ghost legz-btn--lg">Refund / all orders</Link>
            </div>
          </section>
          <p className="mt-4"><Link href="/owner" className="legz-btn legz-btn--ghost legz-btn--sm">Back to your store home</Link></p>
        </>
      )}
    </div>
  );
}

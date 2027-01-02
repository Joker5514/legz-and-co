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
                <Link href="/admin/hub" className="legz-btn legz-btn--ghost legz-btn--sm">Inventory · invoices · alerts</Link>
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

type ProductForm = {
  name: string; price: string; category: string; description: string;
  imageUrl: string; sizes: string; colors: string; status: string; customizable: boolean;
};
const emptyForm: ProductForm = {
  name: "", price: "", category: "", description: "", imageUrl: "",
  sizes: "S, M, L, XL, 2XL", colors: "", status: "inactive", customizable: true,
};
const splitList = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 20);
const variantsFrom = (sizes: string, colors: string) => {
  const ss = splitList(sizes); const cs = splitList(colors);
  const out: { name: string; size?: string; color?: string }[] = [];
  for (const size of ss.length ? ss : [undefined]) for (const color of cs.length ? cs : [undefined]) {
    if (!size && !color) continue;
    out.push({ name: [color, size].filter(Boolean).join(" / "), size, color });
  }
  return out.slice(0, 100);
};
const statusLabel = (s: string) =>
  s === "active" ? "Showing to customers" : s === "archived" ? "Hidden (archived)" : "Hidden draft";

function ProductFields({ form, setForm, idPrefix }: {
  form: ProductForm; setForm: (f: ProductForm) => void; idPrefix: string;
}) {
  const set = (k: keyof ProductForm, v: string | boolean) => setForm({ ...form, [k]: v });
  const field = (k: keyof ProductForm, label: string, opts: { placeholder?: string; inputMode?: any; maxLength?: number } = {}) => (
    <div className="legz-input">
      <label htmlFor={idPrefix + "-" + k}>{label}</label>
      <input id={idPrefix + "-" + k} className="legz-field" value={String(form[k])}
        placeholder={opts.placeholder} inputMode={opts.inputMode} maxLength={opts.maxLength}
        onChange={(e) => set(k, e.target.value)} autoComplete="off" />
    </div>
  );
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {field("name", "Product name", { maxLength: 255 })}
      {field("price", "Price (dollars)", { placeholder: "18.00", inputMode: "decimal" })}
      {field("category", "Category", { placeholder: "Crewneck Sweatshirts", maxLength: 100 })}
      <div className="legz-input">
        <label htmlFor={idPrefix + "-status"}>Showing on site</label>
        <select id={idPrefix + "-status"} className="legz-field" value={form.status}
          onChange={(e) => set("status", e.target.value)}>
          <option value="inactive">Hidden draft (preview)</option>
          <option value="active">Showing to customers</option>
          <option value="archived">Hidden (archived)</option>
        </select>
      </div>
      {field("imageUrl", "Picture (site path or https link)", { placeholder: "/products/shirt.webp", maxLength: 500 })}
      {form.imageUrl.trim() ? (
        <img src={form.imageUrl.trim()} alt="" className="h-28 w-28 rounded-lg object-cover border" />
      ) : <p className="legz-muted text-sm self-end">Picture preview shows here.</p>}
      {field("sizes", "Sizes (comma separated)", { placeholder: "S, M, L, XL, 2XL" })}
      {field("colors", "Colors (comma separated, optional)", { placeholder: "Black, Cream" })}
      <div className="legz-input sm:col-span-2">
        <label htmlFor={idPrefix + "-description"}>Description</label>
        <textarea id={idPrefix + "-description"} className="legz-field" rows={3} maxLength={10000}
          value={form.description} onChange={(e) => set("description", e.target.value)} />
      </div>
      <label className="flex items-center gap-3 min-h-11">
        <input type="checkbox" className="h-5 w-5" checked={form.customizable}
          onChange={(e) => set("customizable", e.target.checked)} />
        Customers can personalize this (add a name)
      </label>
    </div>
  );
}

function OwnerProductsBody() {
  const utils = trpc.useUtils();
  const isSuper = useIsSuper();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const list = trpc.owner.products.list.useQuery(
    { limit: 100, offset: 0, search: search.trim() || undefined,
      status: (statusFilter || undefined) as any },
    { retry: false },
  );
  const create = trpc.owner.products.create.useMutation();
  const update = trpc.owner.products.update.useMutation();
  const archive = trpc.owner.products.archive.useMutation();
  const restore = trpc.owner.products.restore.useMutation();
  const remove = trpc.owner.products.delete.useMutation();
  const importStaging = trpc.owner.products.importStaging.useMutation();
  const variantCreate = trpc.owner.variants.create.useMutation();
  const variantDelete = trpc.owner.variants.delete.useMutation();
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [editId, setEditId] = useState<number | null>(null);
  const [editForm, setEditForm] = useState<ProductForm>(emptyForm);
  const [confirmDelete, setConfirmDelete] = useState<any | null>(null);
  const busy = [create, update, archive, restore, remove, importStaging, variantCreate, variantDelete]
    .some((m) => m.isPending);
  const refresh = () => Promise.all([utils.owner.products.list.invalidate(), utils.owner.summary.invalidate()]);
  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); toast.success(ok); await refresh(); return true; }
    catch (err) { errToast(err, "That didn't work. Nothing was changed."); return false; }
  };
  const parsePrice = (v: string) => {
    const cents = dollarsToCents(v);
    if (cents === null || cents <= 0) { toast.error("Enter a price like 18.00."); return null; }
    return cents;
  };

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) { toast.error("Give the product a name first."); return; }
    const cents = parsePrice(form.price); if (cents === null) return;
    const ok = await act(() => create.mutateAsync({
      name: form.name.trim(), basePriceCents: cents,
      category: form.category.trim() || null, description: form.description.trim() || null,
      imageUrl: form.imageUrl.trim() || null, isCustomizable: form.customizable,
      status: form.status as any, variants: variantsFrom(form.sizes, form.colors),
    }), "Product added. " + statusLabel(form.status) + ".");
    if (ok) setForm(emptyForm);
  };

  const startEdit = (p: any) => {
    setEditId(p.id);
    setEditForm({
      name: p.name, price: (p.basePriceCents / 100).toFixed(2), category: p.category ?? "",
      description: p.description ?? "", imageUrl: p.imageUrl ?? "",
      sizes: Array.from(new Set(p.variants.map((v: any) => v.size).filter(Boolean))).join(", "),
      colors: Array.from(new Set(p.variants.map((v: any) => v.color).filter(Boolean))).join(", "),
      status: p.status, customizable: !!p.isCustomizable,
    });
  };
  const saveEdit = async (p: any) => {
    const cents = parsePrice(editForm.price); if (cents === null) return;
    const ok = await act(async () => {
      await update.mutateAsync({
        id: p.id, name: editForm.name.trim(), basePriceCents: cents,
        category: editForm.category.trim() || null, description: editForm.description.trim() || null,
        imageUrl: editForm.imageUrl.trim() || null, isCustomizable: editForm.customizable,
        status: editForm.status as any,
      });
      // Add any new size/color options typed in; existing options stay (remove below).
      const have = new Set(p.variants.map((v: any) => (v.color ?? "") + "|" + (v.size ?? "")));
      for (const v of variantsFrom(editForm.sizes, editForm.colors)) {
        if (!have.has((v.color ?? "") + "|" + (v.size ?? ""))) {
          await variantCreate.mutateAsync({ productId: p.id, ...v });
        }
      }
    }, "Saved " + editForm.name.trim() + " — price and details updated on the site catalog.");
    if (ok) setEditId(null);
  };

  const products = list.data?.products ?? [];
  return (
    <div className="legz-page">
      <header>
        <p className="legz-eyebrow">Your store</p>
        <h1 className="legz-h1 legz-gradient-text mt-2">Products &amp; prices</h1>
        <p className="legz-muted mt-2">
          Add, edit, set prices, show/hide{isSuper ? ", or permanently delete" : ""} products on the
          actual site catalog. Changes save to the store database and are audit-logged.
        </p>
      </header>

      <section className="legz-card mt-6 flex flex-col gap-3" aria-labelledby="import-h">
        <h2 id="import-h" className="legz-h3">Staged inventory (67 designs)</h2>
        <p className="legz-muted">
          Pull the 28 conew designs + 39 New Year tees into this catalog so you can edit their
          prices, pictures, sizes and colors here. Safe to tap again — anything already here is skipped.
          Imported items start as hidden drafts until you show them.
        </p>
        <button type="button" className="legz-btn legz-btn--primary legz-btn--lg w-full sm:w-auto" style={{ whiteSpace: "normal", textAlign: "center" }}
          disabled={busy} aria-busy={importStaging.isPending || undefined}
          onClick={() => void act(async () => {
            const r: any = await importStaging.mutateAsync();
            toast.success(r.imported ? `Imported ${r.imported} designs (${r.skipped} already here).` : "All 67 designs are already in the catalog.");
          }, "Staged inventory is in the catalog.")}>
          {importStaging.isPending ? "Importing…" : "Import staged inventory into catalog"}
        </button>
      </section>

      <form id="add" onSubmit={add} className="legz-card mt-6 flex flex-col gap-4" aria-labelledby="add-h">
        <h2 id="add-h" className="legz-h3">Add product</h2>
        <ProductFields form={form} setForm={setForm} idPrefix="op" />
        <button type="submit" className="legz-btn legz-btn--primary legz-btn--lg" disabled={busy}
          aria-busy={create.isPending || undefined}>
          {create.isPending ? "Adding…" : "Add product"}
        </button>
      </form>

      <section className="legz-card mt-6" aria-labelledby="list-h">
        <h2 id="list-h" className="legz-h3">Your products{list.data ? ` (${list.data.total})` : ""}</h2>
        <div className="grid gap-3 mt-4 sm:grid-cols-2">
          <div className="legz-input">
            <label htmlFor="op-search">Search products</label>
            <input id="op-search" className="legz-field" value={search} maxLength={100}
              placeholder="Name, category or SKU" onChange={(e) => setSearch(e.target.value)} />
          </div>
          <div className="legz-input">
            <label htmlFor="op-status-filter">Show</label>
            <select id="op-status-filter" className="legz-field" value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All products</option>
              <option value="active">Showing to customers</option>
              <option value="inactive">Hidden drafts</option>
              <option value="archived">Hidden (archived)</option>
            </select>
          </div>
        </div>
        {list.isLoading ? (
          <div className="space-y-3 mt-4" aria-busy="true" aria-label="Loading products">{[0, 1].map((i) => <div key={i} className="legz-skel h-16" />)}</div>
        ) : list.error && !list.data ? (
          <ErrorState title="Couldn't load your products" body="Nothing was changed." onRetry={() => void list.refetch()} retrying={list.isFetching} />
        ) : products.length === 0 ? (
          <EmptyState title="No products found" body="Import the staged inventory above, add a product, or clear the search." />
        ) : (
          <ul className="mt-4 space-y-4">
            {products.map((p: any) => (
              <li key={p.id} className="legz-option flex-col items-stretch gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  {p.imageUrl ? <img src={p.imageUrl} alt="" className="h-16 w-16 rounded-lg object-cover border" /> : null}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{p.name}</p>
                    <p className="text-sm legz-muted">
                      <MoneyText cents={p.basePriceCents} /> · {statusLabel(p.status)}
                      {p.category ? " · " + p.category : ""}
                      {p.variants.length ? " · " + p.variants.length + " size/color options" : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="legz-btn legz-btn--secondary legz-btn--sm" disabled={busy}
                      onClick={() => (editId === p.id ? setEditId(null) : startEdit(p))}>
                      {editId === p.id ? "Close edit" : "Edit / set price"}
                    </button>
                    {p.status === "active" ? (
                      <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm" disabled={busy}
                        onClick={() => void act(() => archive.mutateAsync({ id: p.id }), p.name + " is hidden from customers.")}>Hide</button>
                    ) : (
                      <button type="button" className="legz-btn legz-btn--primary legz-btn--sm" disabled={busy}
                        onClick={() => void act(() => restore.mutateAsync({ id: p.id, status: "active" }), p.name + " is showing to customers.")}>Show to customers</button>
                    )}
                    {isSuper ? (
                      <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm" disabled={busy}
                        onClick={() => setConfirmDelete(p)}>Delete…</button>
                    ) : p.status !== "archived" ? (
                      <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm" disabled={busy}
                        onClick={() => void act(() => archive.mutateAsync({ id: p.id }), p.name + " archived (hidden). Developer can permanently delete it.")}>Archive</button>
                    ) : null}
                  </div>
                </div>
                {editId === p.id && (
                  <div className="flex flex-col gap-4 border-t pt-4">
                    <ProductFields form={editForm} setForm={setEditForm} idPrefix={"edit-" + p.id} />
                    {p.variants.length > 0 && (
                      <div>
                        <p className="font-semibold text-sm">Size/color options (tap × to remove one)</p>
                        <div className="flex flex-wrap gap-2 mt-2">
                          {p.variants.map((v: any) => (
                            <button key={v.id} type="button" disabled={busy}
                              className="legz-btn legz-btn--ghost legz-btn--sm"
                              aria-label={"Remove option " + v.name}
                              onClick={() => void act(() => variantDelete.mutateAsync({ id: v.id }), "Removed option " + v.name + ".")}>
                              {v.name} ×
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className="legz-btn legz-btn--primary" disabled={busy}
                        onClick={() => void saveEdit(p)}>Save changes</button>
                      <button type="button" className="legz-btn legz-btn--ghost" disabled={busy}
                        onClick={() => setEditId(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,.7)" }} role="dialog" aria-modal="true" aria-labelledby="del-h">
          <div className="legz-card w-full max-w-md">
            <h2 id="del-h" className="legz-h3">Permanently delete this product?</h2>
            <p className="legz-muted mt-2">
              “{confirmDelete.name}” (<MoneyText cents={confirmDelete.basePriceCents} />) and its
              size/color options will be removed from the site catalog for good. This cannot be undone.
              Products with order history can't be deleted — archive those instead.
            </p>
            <div className="flex flex-wrap gap-2 mt-4">
              <button type="button" className="legz-btn legz-btn--primary" disabled={busy}
                onClick={async () => {
                  const ok = await act(() => remove.mutateAsync({ id: confirmDelete.id }),
                    confirmDelete.name + " deleted from the catalog.");
                  if (ok) setConfirmDelete(null);
                }}>
                {remove.isPending ? "Deleting…" : "Yes, delete permanently"}
              </button>
              <button type="button" className="legz-btn legz-btn--ghost" disabled={busy}
                onClick={() => setConfirmDelete(null)}>Keep product</button>
            </div>
          </div>
        </div>
      )}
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
            {field("turnaround", "Turnaround customers should expect", { placeholder: "e.g. Made to order in 2–3 business days after payment" })}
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

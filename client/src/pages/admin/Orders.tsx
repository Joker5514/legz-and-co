import { useState } from "react";
import { Link } from "wouter";
import { toast } from "sonner";
import { Boxes, MapPinOff, PackageCheck, Search } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { trpc } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { OrderStatusLabel, PaymentStatusLabel } from "@/components/admin/StatusLabel";
import { OwnerShell } from "@/components/legz/OwnerShell";
import { MoneyText } from "@/components/legz/MoneyText";
import { EmptyState } from "@/components/legz/EmptyState";
import { ErrorState } from "@/components/legz/ErrorState";
import { Reveal } from "@/components/legz/Reveal";
import { ConfirmDialog } from "@/components/legz/ConfirmDialog";
import { decimalToCents, formatCents } from "@/components/legz/money";
import { cancelOrderConfirmBody, canCancelOrder, ORDER_TABS, rowAction, tabCount } from "@/components/legz/orderTabs";
import { centsToInput, parseRefundAmount, pendingRefundCents } from "@/components/legz/refund";
import type { ConfirmCopy } from "@/components/legz/killSwitchCopy";
import { customizationSummary } from "../storefront";

const STATUSES = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "refunded"] as const;
type Status = (typeof STATUSES)[number];
// "cancelled" mirrors the server: before shipping, while payment is unpaid,
// legacy NULL, or awaiting_payment (its Square link is deactivated on cancel).
const NEXT: Record<string, Status[]> = {
  pending: ["cancelled"],
  confirmed: ["processing", "shipped", "cancelled"],
  processing: ["shipped", "cancelled"],
  shipped: ["delivered"],
};
const NEXT_LABEL: Record<string, string> = { processing: "Start printing", shipped: "Mark shipped", delivered: "Mark delivered", cancelled: "Cancel order…" };
const PAGE = 50;
const when = (d: string | Date | null | undefined) => (d ? new Date(d).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");
const money = (v: string | number | null | undefined) => <MoneyText cents={decimalToCents(v as any)} fallback="—" />;

/** o02: owner orders on real data (admin.orders.*), with forward-only status changes and the refund sheet (payment.refundPayment). */
export default function AdminOrders() {
  return <OwnerShell><OrdersBody /></OwnerShell>;
}

function OrdersBody() {
  const [search, setSearch] = useState("");
  const [tabKey, setTabKey] = useState("all");
  const [openId, setOpenId] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const tab = ORDER_TABS.find((t) => t.key === tabKey) ?? ORDER_TABS[0];
  const list = trpc.admin.orders.list.useQuery(
    { search: search || undefined, status: tab.status, paymentStatus: tab.paymentStatus, limit: PAGE, offset },
    { retry: false },
  );
  const summary = trpc.admin.summary.useQuery(undefined, { retry: false, staleTime: 60_000 });
  const total = list.data?.total ?? 0;
  const rows = list.data?.rows ?? [];
  const printQueue = summary.data?.awaitingFulfilment;

  return (
    <div className="legz-page">
      <Reveal i={0} as="header" className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="legz-eyebrow">Owner</p>
          <h1 className="legz-h1 legz-gradient-text mt-2">Orders</h1>
          <p className="legz-muted mt-2">Paid, printing and shipping. Status only moves forward; refunds go through Square.</p>
        </div>
        <Link href="/admin/fulfillment" className="legz-btn legz-btn--primary">
          <PackageCheck className="h-4 w-4" aria-hidden="true" /><span>Print queue{typeof printQueue === "number" ? " (" + printQueue + ")" : ""}</span>
        </Link>
      </Reveal>

      <Reveal i={1} className="flex flex-col gap-3">
        <div className="legz-chips" role="group" aria-label="Filter orders">
          {ORDER_TABS.map((t) => {
            const n = tabCount(t, list.data?.byStatus);
            return (
              <button key={t.key} type="button" className="legz-chip" aria-pressed={tabKey === t.key} onClick={() => { setTabKey(t.key); setOffset(0); }}>
                {t.label}{n !== null && <span className="legz-chip__n">{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="legz-input max-w-md">
          <label htmlFor="order-search" className="sr-only">Search orders</label>
          <div className="relative">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 legz-faint" aria-hidden="true" />
            <input id="order-search" className="legz-field w-full" style={{ paddingLeft: 36 }} placeholder="Order number, email or name" value={search}
              onChange={(e) => { setSearch(e.target.value); setOffset(0); }} />
          </div>
        </div>
      </Reveal>

      <Reveal i={2} solid as="section" className="legz-card legz-shell-card" aria-label="Orders">
        {list.isLoading ? (
          <div className="space-y-3" aria-busy="true" aria-label="Loading orders">{[0, 1, 2, 3].map((i) => <div key={i} className="legz-skel h-12" />)}</div>
        ) : list.error ? (
          <ErrorState title="Couldn't load orders" body={list.error.data?.code === "FORBIDDEN" ? "Owner access required." : "The order list didn't load. Nothing was changed."} onRetry={() => list.refetch()} retrying={list.isFetching} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Boxes} title={search || tab.key !== "all" ? "No orders match" : "No orders yet"} body={search || tab.key !== "all" ? "Try another filter or search." : "Paid orders land here as soon as checkout completes."} />
        ) : (
          <>
            <div className="legz-table-wrap overflow-x-auto">
              <table className="legz-table">
                <caption className="sr-only">Orders, newest first</caption>
                <thead><tr><th scope="col">Order</th><th scope="col">Customer</th><th scope="col">Payment</th><th scope="col">Stage</th><th scope="col">Placed</th><th scope="col" className="num">Total</th><th scope="col"><span className="sr-only">Action</span></th></tr></thead>
                <tbody>
                  {rows.map((o) => { const a = rowAction(o); return (
                    <tr key={o.id}>
                      <td><span className="font-semibold">{o.orderNumber}</span><span className="legz-faint block text-xs">#{o.id}</span></td>
                      <td className="max-w-[200px]"><span className="block truncate">{o.customerName ?? "Guest"}</span><span className="legz-faint block truncate text-xs">{o.contactEmail ?? o.customerEmail ?? "no email"}</span></td>
                      <td><PaymentStatusLabel status={o.paymentStatus} /></td>
                      <td><span className="inline-flex flex-wrap items-center gap-1"><OrderStatusLabel status={o.status} />{!o.shippingAddressId && <span className="legz-badge legz-badge--warn" title="No shipping address"><MapPinOff className="h-3.5 w-3.5" aria-hidden="true" />No address</span>}</span></td>
                      <td className="legz-num legz-muted">{when(o.createdAt)}</td>
                      <td className="num font-semibold">{money(o.total)}</td>
                      <td className="text-right"><button type="button" className={cn("legz-btn legz-btn--sm", a.primary ? "legz-btn--primary" : "legz-btn--secondary")} onClick={() => setOpenId(o.id)}>{a.label}<span className="sr-only"> order {o.orderNumber}</span></button></td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            </div>
            <ul className="legz-cards">
              {rows.map((o) => { const a = rowAction(o); return (
                <li key={o.id} className="legz-card legz-card--raised">
                  <dl className="legz-kv">
                    <dt>Order</dt><dd className="font-semibold">{o.orderNumber}</dd>
                    <dt>Customer</dt><dd>{o.customerName ?? "Guest"}</dd>
                    <dt>Payment</dt><dd><PaymentStatusLabel status={o.paymentStatus} /></dd>
                    <dt>Stage</dt><dd><OrderStatusLabel status={o.status} /></dd>
                    {!o.shippingAddressId && <><dt>Ship to</dt><dd><span className="legz-badge legz-badge--warn"><MapPinOff className="h-3.5 w-3.5" aria-hidden="true" />No address</span></dd></>}
                    <dt>Placed</dt><dd className="legz-num">{when(o.createdAt)}</dd>
                    <dt>Total</dt><dd className="font-semibold">{money(o.total)}</dd>
                  </dl>
                  <div className="flex justify-end mt-3"><button type="button" className={cn("legz-btn legz-btn--sm", a.primary ? "legz-btn--primary" : "legz-btn--secondary")} onClick={() => setOpenId(o.id)}>{a.label}<span className="sr-only"> order {o.orderNumber}</span></button></div>
                </li>
              ); })}
            </ul>
          </>
        )}
      </Reveal>
      {total > PAGE && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm legz-muted legz-num">Showing {Math.min(offset + 1, total)}–{Math.min(offset + PAGE, total)} of {total}</span>
          <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</button>
          <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</button>
        </div>
      )}
      <OrderSheet id={openId} onClose={() => setOpenId(null)} onChanged={() => list.refetch()} />
    </div>
  );
}

function OrderSheet({ id, onClose, onChanged }: { id: number | null; onClose: () => void; onChanged: () => void }) {
  const detail = trpc.admin.orders.get.useQuery({ id: id ?? 0 }, { enabled: !!id, retry: false });
  const updateStatus = trpc.admin.orders.updateStatus.useMutation();
  const refund = trpc.payment.refundPayment.useMutation();
  const [amount, setAmount] = useState<string | null>(null); // null = default to the remainder
  const [confirm, setConfirm] = useState<{ copy: ConfirmCopy; run: () => void } | null>(null);
  const d = detail.data;

  const changeStatus = async (status: Status) => {
    try { await updateStatus.mutateAsync({ id: id!, status }); toast.success("Order marked " + status + "."); detail.refetch(); onChanged(); }
    catch (e: any) { toast.error(e.message); }
  };
  const doRefund = async (cents: number) => {
    try {
      const r = await refund.mutateAsync({ orderId: id!, amountCents: cents });
      toast.success("Refund sent to Square (" + r.status + "). It shows as refunded once Square confirms.");
      setAmount(null); detail.refetch(); onChanged();
    } catch (e: any) { toast.error(e.message); }
  };

  const refundable = d?.refundableCents ?? 0;
  const amountText = amount ?? centsToInput(refundable);
  const parsed = parseRefundAmount(amountText, refundable);
  const pendingCents = pendingRefundCents(d?.refunds as any);
  const customer = d?.customer?.name ?? d?.order.contactEmail ?? d?.customer?.email ?? "this customer";

  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) { onClose(); setAmount(null); } }}>
      <SheetContent className="legz-scope legz-sheet w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="legz-h3">{d?.order.orderNumber ?? "Order #" + id}</SheetTitle>
          <SheetDescription className="legz-muted">Order #{id}{d ? " · " + when(d.order.createdAt) : ""}</SheetDescription>
        </SheetHeader>
        {detail.isLoading ? (
          <div className="px-4 space-y-3" aria-busy="true" aria-label="Loading order">{[0, 1, 2].map((i) => <div key={i} className="legz-skel h-16" />)}</div>
        ) : detail.error ? (
          <ErrorState title="Couldn't load this order" body="Nothing was changed." onRetry={() => detail.refetch()} retrying={detail.isFetching} />
        ) : !d ? (
          <EmptyState title="Order not found" />
        ) : (
          <div className="space-y-5 px-4 pb-6 text-sm">
            <div className="flex flex-wrap gap-2"><OrderStatusLabel status={d.order.status} /><PaymentStatusLabel status={d.order.paymentStatus} />
              {pendingCents > 0 && <span className="legz-badge legz-badge--warn">Refund pending · <MoneyText cents={pendingCents} /></span>}</div>
            <section>
              <h3 className="legz-eyebrow mb-2">Customer</h3>
              <p>{d.customer?.name ?? "—"}</p>
              <p className="break-all legz-muted">{d.order.contactEmail ?? d.customer?.email ?? "No email on file"}</p>
              <p className="legz-muted">{d.shippingAddress?.phone ?? d.customer?.phone ?? "No phone on file"}</p>
              <Link href={"/owner/orders/" + d.order.id} className="legz-btn legz-btn--secondary legz-btn--sm mt-2">Open make sheet</Link>
            </section>
            <section>
              <h3 className="legz-eyebrow mb-2">Ship to</h3>
              {d.shippingAddress ? (
                <address className="not-italic legz-muted">
                  {d.shippingAddress.fullName}<br />{d.shippingAddress.street1}{d.shippingAddress.street2 ? ", " + d.shippingAddress.street2 : ""}<br />
                  {d.shippingAddress.city}{d.shippingAddress.state ? ", " + d.shippingAddress.state : ""} {d.shippingAddress.postalCode}<br />{d.shippingAddress.country}
                  {d.shippingAddress.phone ? <><br />{d.shippingAddress.phone}</> : null}
                </address>
              ) : <p className="legz-badge legz-badge--warn"><MapPinOff className="h-3.5 w-3.5" aria-hidden="true" />No shipping address on this order</p>}
            </section>
            <section>
              <h3 className="legz-eyebrow mb-2">Items</h3>
              <ul className="space-y-1">
                {d.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2"><span>{i.quantity} × {i.productName ?? "Product " + i.productId}{i.variantName ? " (" + i.variantName + ")" : ""}
                    {customizationSummary(i.customizationData).length > 0
                      ? <span className="block text-xs legz-muted">{customizationSummary(i.customizationData).join(" · ")}</span>
                      : <span className="block text-xs legz-muted">No size/color/name saved on this line</span>}
                  </span><span className="legz-num">{money(i.totalPrice)}</span></li>
                ))}
              </ul>
              <div className="mt-2 border-t pt-2 space-y-0.5" style={{ borderColor: "var(--line-700)" }}>
                <div className="flex justify-between"><span className="legz-muted">Shipping</span><span>{money(d.order.shippingCost)}</span></div>
                <div className="flex justify-between"><span className="legz-muted">Tax</span><span>{money(d.order.taxCost)}</span></div>
                <div className="flex justify-between font-bold"><span>Total</span><span>{money(d.order.total)}</span></div>
              </div>
            </section>
            {(() => {
              const next = (NEXT[d.order.status ?? "pending"] ?? []).filter((s) => s !== "cancelled" || canCancelOrder(d.order));
              if (!next.length) return null;
              return (
                <section>
                  <h3 className="legz-eyebrow mb-2">Move order to</h3>
                  <div className="flex flex-wrap gap-2">
                    {next.map((s) => (
                      <button key={s} type="button" className={cn("legz-btn legz-btn--sm", s === "cancelled" ? "legz-btn--danger" : "legz-btn--secondary")} disabled={updateStatus.isPending}
                        onClick={() => s === "cancelled"
                          ? setConfirm({ copy: { title: "Cancel " + d.order.orderNumber + "?", body: cancelOrderConfirmBody(d.order), confirmLabel: "Yes, cancel order", tone: "danger" }, run: () => void changeStatus(s) })
                          : void changeStatus(s)}>
                        {NEXT_LABEL[s] ?? s}
                      </button>
                    ))}
                  </div>
                </section>
              );
            })()}

            <section className="legz-refund" aria-labelledby="refund-h">
              <h3 id="refund-h" className="legz-h3" style={{ fontSize: "1.15rem" }}>Refund</h3>
              <dl className="mt-2">
                <div className="legz-refund__row"><dt className="legz-muted">Paid</dt><dd>{["paid", "partially_refunded", "refunded"].includes(d.order.paymentStatus ?? "") ? money(d.order.total) : "Not paid"}</dd></div>
                <div className="legz-refund__row"><dt className="legz-muted">Already refunded</dt><dd><MoneyText cents={d.order.refundedCents ?? 0} /></dd></div>
                {pendingCents > 0 && <div className="legz-refund__row"><dt className="legz-muted">Pending at Square</dt><dd><MoneyText cents={pendingCents} /></dd></div>}
                <div className="legz-refund__row legz-refund__row--total"><dt>Refundable remainder</dt><dd><MoneyText cents={refundable} /></dd></div>
              </dl>
              {refundable > 0 ? (
                <div className="mt-3 flex flex-col gap-2">
                  <div className="legz-input">
                    <label htmlFor="refund-amount">Amount (defaults to the full remainder)</label>
                    <input id="refund-amount" className="legz-field" inputMode="decimal" autoComplete="off" value={amountText}
                      aria-invalid={!parsed.ok} aria-describedby="refund-help" onChange={(e) => setAmount(e.target.value)} />
                  </div>
                  <p id="refund-help" className={parsed.ok ? "legz-faint text-xs" : "legz-err"} role={parsed.ok ? undefined : "alert"}>
                    {parsed.ok ? "Status stays “Refund pending” until Square's webhook reports the refund COMPLETED." : parsed.error}
                  </p>
                  <button type="button" className="legz-btn legz-btn--danger legz-btn--sm" disabled={!parsed.ok || refund.isPending}
                    onClick={() => parsed.ok && setConfirm({
                      copy: { title: "Refund " + centsLabel(parsed.cents) + " to " + customer + "?",
                        body: [(parsed.full ? "This refunds the full remainder of " : "This refunds part of ") + d.order.orderNumber + " through Square, to the card that paid.", "Refunds can't be undone. The order shows as refunded only after Square confirms."],
                        confirmLabel: "Yes, refund " + centsLabel(parsed.cents), tone: "danger" },
                      run: () => void doRefund(parsed.cents) })}>
                    {refund.isPending ? "Sending to Square…" : "Refund…"}
                  </button>
                </div>
              ) : (
                <p className="legz-faint text-sm mt-2">{["paid", "partially_refunded"].includes(d.order.paymentStatus ?? "") ? "Nothing left to refund (pending refunds count against the remainder)." : "Refunds open once Square reports this order paid."}</p>
              )}
            </section>
            {d.refunds.length > 0 && (
              <section>
                <h3 className="legz-eyebrow mb-2">Refund history</h3>
                <ul className="space-y-1">
                  {d.refunds.map((r) => (
                    <li key={r.id} className="flex justify-between gap-2"><span><MoneyText cents={r.amountCents} /> · {r.status === "pending" ? "Refund pending" : r.status}</span><span className="legz-muted legz-num">{when(r.createdAt)}</span></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
        <ConfirmDialog open={!!confirm} copy={confirm?.copy ?? null} busy={refund.isPending || updateStatus.isPending}
          onOpenChange={(o) => { if (!o) setConfirm(null); }} onConfirm={() => confirm?.run()} />
      </SheetContent>
    </Sheet>
  );
}

function centsLabel(cents: number): string {
  return formatCents(cents);
}

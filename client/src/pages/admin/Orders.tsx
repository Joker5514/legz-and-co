import { useState } from "react";
import AdminLayout from "@/components/AdminLayout";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { Loader2, Search } from "lucide-react";
import { OrderStatusLabel, PaymentStatusLabel, formatCents, formatMoney } from "@/components/admin/StatusLabel";

const STATUSES = ["pending", "confirmed", "processing", "shipped", "delivered", "cancelled", "refunded"] as const;
type Status = (typeof STATUSES)[number];
// "cancelled" is offered only while no checkout link exists (paymentStatus
// unpaid); see canTransitionOrderStatus on the server.
const NEXT: Record<string, Status[]> = {
  pending: ["cancelled"],
  confirmed: ["processing", "shipped"],
  processing: ["shipped"],
  shipped: ["delivered"],
};

/** H6: owner orders screen on real data, with status changes and refunds. */
export default function AdminOrders() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<Status | "all">("all");
  const [openId, setOpenId] = useState<number | null>(null);
  const [offset, setOffset] = useState(0);
  const PAGE = 50;
  const list = trpc.admin.orders.list.useQuery({ search: search || undefined, status: status === "all" ? undefined : status, limit: PAGE, offset });
  const total = list.data?.total ?? 0;

  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold mb-1">Orders</h1>
          <p className="text-muted-foreground">Every order in the database. Status changes only move forward; refunds go through Square.</p>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
          {(["all", ...STATUSES] as const).map((s) => (
            <Button key={s} size="sm" variant={status === s ? "default" : "outline"} className="min-h-11" onClick={() => { setStatus(s); setOffset(0); }} aria-pressed={status === s}>
              {s === "all" ? "All" : s} {s !== "all" && list.data?.byStatus?.[s] ? "(" + list.data.byStatus[s] + ")" : ""}
            </Button>
          ))}
        </div>

        <div className="flex gap-2 max-w-xl">
          <Label htmlFor="order-search" className="sr-only">Search orders</Label>
          <Input id="order-search" placeholder="Order number, email or name" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} className="min-h-11" />
          <Search className="w-5 h-5 self-center text-muted-foreground" aria-hidden="true" />
        </div>

        {list.isLoading ? (
          <div className="flex items-center gap-2 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /> Loading orders…</div>
        ) : list.error ? (
          <Card><CardContent className="pt-6 text-destructive">Couldn't load orders: {list.error.message}</CardContent></Card>
        ) : !list.data?.rows.length ? (
          <Card><CardContent className="pt-6 text-muted-foreground">No orders match.</CardContent></Card>
        ) : (
          <ul className="space-y-2">
            {list.data.rows.map((o) => (
              <li key={o.id}>
                <button type="button" onClick={() => setOpenId(o.id)}
                  className="w-full text-left rounded-lg border border-border p-4 hover:bg-muted/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary min-h-11">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold">#{o.id} · {o.orderNumber}</span>
                    <span className="font-bold">{formatMoney(o.total)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <OrderStatusLabel status={o.status} />
                    <PaymentStatusLabel status={o.paymentStatus} />
                    <span className="break-all">{o.customerName ?? "Customer"} · {o.contactEmail ?? o.customerEmail ?? "no email"}</span>
                    <span>{o.createdAt ? new Date(o.createdAt).toLocaleString() : ""}</span>
                    {!o.shippingAddressId && <span className="text-amber-300">No shipping address</span>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        )}
        {total > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">Showing {Math.min(offset + 1, total)}–{Math.min(offset + PAGE, total)} of {total}</span>
            <Button variant="outline" className="min-h-11" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE))}>Previous</Button>
            <Button variant="outline" className="min-h-11" disabled={offset + PAGE >= total} onClick={() => setOffset(offset + PAGE)}>Next</Button>
          </div>
        )}
      </div>
      <OrderSheet id={openId} onClose={() => setOpenId(null)} onChanged={() => list.refetch()} />
    </AdminLayout>
  );
}

function OrderSheet({ id, onClose, onChanged }: { id: number | null; onClose: () => void; onChanged: () => void }) {
  const detail = trpc.admin.orders.get.useQuery({ id: id ?? 0 }, { enabled: !!id });
  const updateStatus = trpc.admin.orders.updateStatus.useMutation();
  const refund = trpc.payment.refundPayment.useMutation();
  const [amount, setAmount] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const d = detail.data;

  const changeStatus = async (status: Status) => {
    try { await updateStatus.mutateAsync({ id: id!, status }); toast.success("Order marked " + status); setConfirmCancel(false); detail.refetch(); onChanged(); }
    catch (e: any) { toast.error(e.message); setConfirmCancel(false); }
  };
  const doRefund = async () => {
    const cents = amount ? Math.round(parseFloat(amount) * 100) : undefined;
    if (cents !== undefined && (!Number.isFinite(cents) || cents <= 0)) { toast.error("Enter a valid amount"); return; }
    try {
      const r = await refund.mutateAsync({ orderId: id!, amountCents: cents });
      toast.success("Refund " + formatCents(r.amountCents) + " sent to Square (" + r.status + ")");
      setAmount(""); setConfirming(false); detail.refetch(); onChanged();
    } catch (e: any) { toast.error(e.message); setConfirming(false); }
  };

  return (
    <Sheet open={!!id} onOpenChange={(o) => { if (!o) { onClose(); setConfirming(false); setConfirmCancel(false); } }}>
      <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Order #{id}</SheetTitle>
          <SheetDescription>{d?.order.orderNumber}</SheetDescription>
        </SheetHeader>
        {detail.isLoading ? (
          <div className="p-4 text-muted-foreground">Loading…</div>
        ) : detail.error ? (
          <div className="p-4 text-destructive">Couldn't load this order: {detail.error.message}</div>
        ) : !d ? (
          <div className="p-4 text-muted-foreground">Order not found.</div>
        ) : (
          <div className="space-y-5 p-4 text-sm">
            <div className="flex flex-wrap gap-2"><OrderStatusLabel status={d.order.status} /><PaymentStatusLabel status={d.order.paymentStatus} /></div>
            <section>
              <h3 className="font-semibold mb-1">Customer</h3>
              <p>{d.customer?.name ?? "—"}</p>
              <p className="break-all">{d.order.contactEmail ?? d.customer?.email ?? "No email on file"}</p>
            </section>
            <section>
              <h3 className="font-semibold mb-1">Ship to</h3>
              {d.shippingAddress ? (
                <address className="not-italic">
                  {d.shippingAddress.fullName}<br />{d.shippingAddress.street1}{d.shippingAddress.street2 ? ", " + d.shippingAddress.street2 : ""}<br />
                  {d.shippingAddress.city}{d.shippingAddress.state ? ", " + d.shippingAddress.state : ""} {d.shippingAddress.postalCode}<br />{d.shippingAddress.country}
                  {d.shippingAddress.phone ? <><br />{d.shippingAddress.phone}</> : null}
                </address>
              ) : <p className="text-amber-300">No shipping address on this order.</p>}
            </section>
            <section>
              <h3 className="font-semibold mb-1">Items</h3>
              <ul className="space-y-1">
                {d.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2"><span>{i.quantity} × {i.productName ?? "Product " + i.productId}{i.variantName ? " (" + i.variantName + ")" : ""}</span><span>{formatMoney(i.totalPrice)}</span></li>
                ))}
              </ul>
              <div className="mt-2 border-t border-border pt-2 space-y-0.5">
                <div className="flex justify-between"><span>Shipping</span><span>{formatMoney(d.order.shippingCost)}</span></div>
                <div className="flex justify-between"><span>Tax</span><span>{formatMoney(d.order.taxCost)}</span></div>
                <div className="flex justify-between font-bold"><span>Total</span><span>{formatMoney(d.order.total)}</span></div>
                {(d.order.refundedCents ?? 0) > 0 && <div className="flex justify-between"><span>Refunded</span><span>−{formatCents(d.order.refundedCents ?? 0)}</span></div>}
              </div>
            </section>
            {(() => {
              const next = (NEXT[d.order.status ?? "pending"] ?? []).filter((s) => s !== "cancelled" || (d.order.paymentStatus ?? "unpaid") === "unpaid");
              if (!next.length) return null;
              return (
                <section>
                  <h3 className="font-semibold mb-2">Move order to</h3>
                  <div className="flex flex-wrap gap-2">
                    {next.map((s) => s === "cancelled" ? (
                      confirmCancel ? (
                        <span key={s} className="flex flex-wrap gap-2">
                          <Button variant="destructive" className="min-h-11" disabled={updateStatus.isPending} onClick={() => changeStatus(s)}>Confirm cancel (final)</Button>
                          <Button variant="ghost" className="min-h-11" onClick={() => setConfirmCancel(false)}>Keep order</Button>
                        </span>
                      ) : (
                        <Button key={s} variant="outline" className="min-h-11" disabled={updateStatus.isPending} onClick={() => setConfirmCancel(true)}>Cancel order…</Button>
                      )
                    ) : (
                      <Button key={s} variant="outline" className="min-h-11" disabled={updateStatus.isPending} onClick={() => changeStatus(s)}>{s}</Button>
                    ))}
                  </div>
                </section>
              );
            })()}
            {d.refundableCents > 0 && (
              <section className="rounded-lg border border-border p-3">
                <h3 className="font-semibold mb-2">Refund (up to {formatCents(d.refundableCents)})</h3>
                <Label htmlFor="refund-amount">Amount in dollars (leave blank for the full remainder)</Label>
                <Input id="refund-amount" inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setConfirming(false); }} className="mt-1 min-h-11" placeholder={(d.refundableCents / 100).toFixed(2)} />
                {!confirming ? (
                  <Button className="mt-2 min-h-11" variant="outline" onClick={() => setConfirming(true)}>Refund…</Button>
                ) : (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <Button className="min-h-11" variant="destructive" disabled={refund.isPending} onClick={doRefund}>
                      Confirm refund of {amount ? "$" + amount : formatCents(d.refundableCents)}
                    </Button>
                    <Button className="min-h-11" variant="ghost" onClick={() => setConfirming(false)}>Cancel</Button>
                  </div>
                )}
                <p className="mt-2 text-xs text-muted-foreground">The order shows as refunded only after Square confirms the refund is complete.</p>
              </section>
            )}
            {d.refunds.length > 0 && (
              <section>
                <h3 className="font-semibold mb-1">Refund history</h3>
                <ul className="space-y-1">
                  {d.refunds.map((r) => (
                    <li key={r.id} className="flex justify-between gap-2"><span>{formatCents(r.amountCents)} · {r.status}</span><span>{new Date(r.createdAt).toLocaleString()}</span></li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

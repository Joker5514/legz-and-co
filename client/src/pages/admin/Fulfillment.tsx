import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import AdminLayout from "@/components/AdminLayout";
import { trpc } from "@/lib/trpc";
import { toast } from "sonner";
import { OrderStatusLabel, formatMoney } from "@/components/admin/StatusLabel";

const TABS = [
  { key: "confirmed", label: "Paid - to start", next: "processing" },
  { key: "processing", label: "In production", next: "shipped" },
  { key: "shipped", label: "Shipped", next: "delivered" },
] as const;

/** H6: fulfilment queue = paid orders by stage, from the database. */
export default function AdminFulfillment() {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("confirmed");
  const list = trpc.admin.orders.list.useQuery({ status: tab, limit: 100, offset: 0 });
  const update = trpc.admin.orders.updateStatus.useMutation();
  const current = TABS.find((t) => t.key === tab)!;
  const advance = async (id: number) => {
    try { await update.mutateAsync({ id, status: current.next }); toast.success("Order #" + id + " moved to " + current.next); list.refetch(); }
    catch (e: any) { toast.error(e.message); }
  };
  return (
    <AdminLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-bold mb-1">Fulfilment</h1>
          <p className="text-muted-foreground">Only paid orders appear here. Moves are forward-only.</p>
        </div>
        <div className="flex flex-wrap gap-2" role="tablist">
          {TABS.map((t) => (
            <Button key={t.key} role="tab" aria-selected={tab === t.key} variant={tab === t.key ? "default" : "outline"} className="min-h-11" onClick={() => setTab(t.key)}>
              {t.label} {list.data?.byStatus?.[t.key] ? "(" + list.data.byStatus[t.key] + ")" : ""}
            </Button>
          ))}
        </div>
        {list.isLoading ? <p className="text-muted-foreground">Loading…</p>
          : list.error && !list.data ? <Card><CardContent className="pt-6 text-destructive">Couldn't load this queue: {list.error.message}. This is an error, not an empty queue.</CardContent></Card>
          : !list.data?.rows.length ? <Card><CardContent className="pt-6 text-muted-foreground">Nothing in this stage.</CardContent></Card>
          : (
            <>
            {list.data.total > list.data.rows.length && (
              <p className="text-sm text-amber-300" role="status">Showing {list.data.rows.length} of {list.data.total} orders in this stage (newest first). Advance these to see the rest, or use the Orders screen to page through all of them.</p>
            )}
            <ul className="space-y-2">
              {list.data.rows.map((o) => (
                <li key={o.id} className="rounded-lg border border-border p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold">#{o.id} · {o.customerName ?? "Customer"}</p>
                    <div className="mt-1 flex flex-wrap gap-2 text-sm"><OrderStatusLabel status={o.status} /><span>{formatMoney(o.total)}</span>
                      {!o.shippingAddressId && <span className="text-amber-300">No shipping address</span>}</div>
                  </div>
                  <Button className="min-h-11" disabled={update.isPending} onClick={() => advance(o.id)}>Mark {current.next}</Button>
                </li>
              ))}
            </ul>
            </>
          )}
      </div>
    </AdminLayout>
  );
}

import { Card } from "@/components/ui/card";
import { Link } from "wouter";
import { trpc } from "@/lib/trpc";
import { AlertCircle, Package, DollarSign, Users, Clock, PauseCircle } from "lucide-react";
import { OrderStatusLabel, PaymentStatusLabel, formatCents, formatMoney } from "@/components/admin/StatusLabel";

/** H6: dashboard numbers come from admin.summary (real DB), never sample data. */
export default function AdminDashboard() {
  const { data, isLoading, error } = trpc.admin.summary.useQuery();
  if (isLoading) return <p className="text-muted-foreground p-6">Loading dashboard…</p>;
  // A failed background refetch keeps the last good data on screen.
  if (!data) return <p className="text-destructive p-6">Couldn't load the dashboard: {error?.message ?? "no data"}</p>;
  const cards = [
    { label: "Total orders", value: String(data.totalOrders), icon: Package },
    { label: "Net paid revenue", value: formatCents(data.netPaidCents), icon: DollarSign },
    { label: "Customers", value: String(data.customers), icon: Users },
    { label: "Awaiting fulfilment", value: String(data.awaitingFulfilment), icon: Clock },
    { label: "Needs attention", value: String(data.heldPaymentEvents + data.pendingRefunds), icon: AlertCircle },
  ];
  return (
    <div className="space-y-6">
      {data.paymentsPaused && (
        <Card className="p-4 border-amber-400/60" role="status">
          <p className="flex items-center gap-2 font-semibold"><PauseCircle className="w-5 h-5" aria-hidden="true" /> Payments are paused (kill switch ON).</p>
          <p className="text-sm text-muted-foreground">{data.heldPaymentEvents} Square event(s) are stored and will replay when you lift the switch in the Command Center.</p>
        </Card>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {cards.map((c) => (
          <Card key={c.label} className="p-6">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm text-muted-foreground">{c.label}</p>
                <p className="text-3xl font-bold">{c.value}</p>
              </div>
              <c.icon className="w-8 h-8 text-primary" aria-hidden="true" />
            </div>
          </Card>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6">
          <h2 className="text-xl font-bold mb-4">Recent orders</h2>
          {data.recent.length === 0 ? <p className="text-muted-foreground">No orders yet.</p> : (
            <ul className="space-y-3">
              {data.recent.map((o) => (
                <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 p-3 bg-muted rounded-lg">
                  <div>
                    <p className="font-semibold">Order #{o.id}</p>
                    <div className="flex flex-wrap gap-1 mt-1"><OrderStatusLabel status={o.status} /><PaymentStatusLabel status={o.paymentStatus} /></div>
                  </div>
                  <span className="font-bold">{formatMoney(o.total)}</span>
                </li>
              ))}
            </ul>
          )}
          <Link href="/admin/orders" className="inline-block mt-4 underline">All orders</Link>
        </Card>
        <Card className="p-6">
          <h2 className="text-xl font-bold mb-4">Queue</h2>
          <ul className="space-y-2">
            <li>Unpaid open orders: <strong>{data.unpaidOpen}</strong></li>
            <li>Paid, awaiting fulfilment: <strong>{data.awaitingFulfilment}</strong></li>
            <li>Refunds waiting on Square: <strong>{data.pendingRefunds}</strong></li>
            <li>Held payment events: <strong>{data.heldPaymentEvents}</strong></li>
          </ul>
          <Link href="/admin/fulfillment" className="inline-block mt-4 underline">Open fulfilment</Link>
        </Card>
      </div>
    </div>
  );
}

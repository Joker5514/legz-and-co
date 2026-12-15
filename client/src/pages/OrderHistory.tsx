import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Loader2, Package, ChevronRight } from "lucide-react";

export default function OrderHistory() {
  const [, navigate] = useLocation();
  const { data: orders, isLoading } = trpc.orders.list.useQuery();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="animate-spin w-8 h-8" />
      </div>
    );
  }

  if (!orders || orders.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-12">
          <h1 className="text-4xl font-bold mb-8">Order History</h1>
          <div className="text-center py-12">
            <Package className="w-16 h-16 text-muted-foreground mx-auto mb-4" />
            <p className="text-xl text-muted-foreground mb-6">No orders yet</p>
            <Button onClick={() => navigate("/products")}>Start Shopping</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-12">
        <h1 className="text-4xl font-bold mb-8">Order History</h1>

        <div className="space-y-4">
          {orders.map((order) => {
            const statusColor = order.status === 'delivered' ? 'bg-green-100 text-green-800' :
              order.status === 'shipped' ? 'bg-blue-100 text-blue-800' :
              order.status === 'processing' ? 'bg-amber-500/15 text-amber-300' :
              'bg-white/10 text-neutral-300';
            
            const statusText = order.status ? order.status.charAt(0).toUpperCase() + order.status.slice(1) : 'Unknown';
            const totalAmount = typeof order.total === 'string' ? parseFloat(order.total) : (typeof order.total === 'number' ? order.total : 0);

            return (
              <Card
                key={order.id}
                className="p-6 cursor-pointer hover:shadow-lg transition-shadow"
                onClick={() => navigate(`/orders/${order.id}`)}
              >
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-4 mb-2">
                      <h3 className="text-lg font-semibold">Order {order.orderNumber}</h3>
                      <span className={`px-3 py-1 rounded-full text-sm font-medium ${statusColor}`}>
                        {statusText}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground mb-2">
                      {new Date(order.createdAt).toLocaleDateString()}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {/* M8: say what the order actually is, not "In Transit" for everything */}
                      {({ pending: order.paymentStatus === 'awaiting_payment' ? 'Awaiting payment' : 'Not paid yet', confirmed: 'Paid - queued for production', processing: 'In production', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled', refunded: 'Refunded' } as Record<string, string>)[order.status ?? 'pending'] ?? order.status}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-2xl font-bold">${totalAmount.toFixed(2)}</p>
                    <ChevronRight className="w-5 h-5 text-muted-foreground mt-2 ml-auto" />
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      </div>
    </div>
  );
}

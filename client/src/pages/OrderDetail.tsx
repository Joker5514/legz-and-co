import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { useRoute, useLocation } from "wouter";
import { Loader2, Truck } from "lucide-react";
import { ResumePaymentButton, canResumePayment } from "@/components/ResumePaymentButton";

export default function OrderDetail() {
  const [match, params] = useRoute("/orders/:id");
  const [, navigate] = useLocation();
  const orderId = params?.id ? parseInt(params.id) : 0;

  const { data: order, isLoading } = trpc.orders.getById.useQuery(
    { id: orderId },
    { enabled: !!orderId }
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="animate-spin w-8 h-8" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Order not found</h1>
          <Button onClick={() => navigate("/orders")}>Back to Orders</Button>
        </div>
      </div>
    );
  }

  const formatPrice = (value: any): string => {
    if (typeof value === 'string') return parseFloat(value).toFixed(2);
    if (typeof value === 'number') return value.toFixed(2);
    return '0.00';
  };

  // L6: dark-theme-safe badges (light text on tinted background, >= 4.5:1).
  const statusColor = order.status === 'delivered' ? 'bg-emerald-500/15 text-emerald-200' :
    order.status === 'shipped' ? 'bg-sky-500/15 text-sky-200' :
    order.status === 'processing' ? 'bg-amber-500/15 text-amber-300' :
    'bg-white/10 text-neutral-300';

  const statusText = order.status ? order.status.charAt(0).toUpperCase() + order.status.slice(1) : 'Unknown';

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-12">
        <Button variant="ghost" onClick={() => navigate("/orders")} className="mb-6">
          ← Back to Orders
        </Button>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-6">
            <Card className="p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h1 className="text-3xl font-bold">Order {order.orderNumber}</h1>
                  <p className="text-muted-foreground">
                    Placed on {new Date(order.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <span className={`px-4 py-2 rounded-lg text-sm font-semibold ${statusColor}`}>
                  {statusText}
                </span>
              </div>
              {canResumePayment(order as any) && (
                <div className="mt-2 flex flex-wrap items-center gap-3">
                  <p className="text-sm text-muted-foreground">This order is saved but hasn't been paid.</p>
                  <ResumePaymentButton orderId={order.id} />
                </div>
              )}
            </Card>

            <Card className="p-6">
              <h2 className="text-2xl font-bold mb-6">Order Items</h2>
              <div className="space-y-4">
                {order.items?.map((item) => (
                  <div key={item.id} className="flex gap-4 pb-4 border-b last:border-b-0">
                    <div className="w-20 h-20 bg-muted rounded flex items-center justify-center">
                      <span className="text-xs text-muted-foreground">Image</span>
                    </div>
                    <div className="flex-1">
                      <p className="font-semibold">Product {item.productId}</p>
                      <p className="text-sm text-muted-foreground">Quantity: {item.quantity}</p>
                      <p className="font-semibold mt-2">${formatPrice(item.totalPrice)}</p>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-6">
              <h2 className="text-2xl font-bold mb-6 flex items-center gap-2">
                <Truck className="w-6 h-6" />
                Shipping Information
              </h2>
              <div className="space-y-3">
                <p className="text-muted-foreground">Tracking updates will appear here</p>
              </div>
            </Card>
          </div>

          <div>
            <Card className="p-6 sticky top-20">
              <h2 className="text-xl font-bold mb-6">Order Summary</h2>

              <div className="space-y-3 mb-6">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>${formatPrice(order.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Shipping</span>
                  <span>${formatPrice(order.shippingCost)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Tax</span>
                  <span>${formatPrice(order.taxCost)}</span>
                </div>
                <div className="border-t pt-3 flex justify-between font-bold">
                  <span>Total</span>
                  <span>${formatPrice(order.total)}</span>
                </div>
              </div>

              {order.status !== 'delivered' && (
                <Button className="w-full mb-3" variant="outline">
                  Track Shipment
                </Button>
              )}

              <Button className="w-full" variant="outline">
                Download Invoice
              </Button>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Loader2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export default function Checkout() {
  const [, navigate] = useLocation();
  const utils = trpc.useUtils();
  const { data: cartItems, isLoading: cartLoading } = trpc.cart.getItems.useQuery();
  const createOrderMutation = trpc.orders.create.useMutation();
  const createCheckoutMutation = trpc.payment.createCheckout.useMutation();

  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    phone: "",
    street1: "",
    street2: "",
    city: "",
    state: "",
    postalCode: "",
    country: "US",
  });

  const subtotal = cartItems?.reduce((sum, item) => {
    const price = typeof item.priceAtTime === "string" 
      ? parseFloat(item.priceAtTime) 
      : item.priceAtTime;
    return sum + price * item.quantity;
  }, 0) || 0;

  const shippingCost = subtotal > 100 ? 0 : 10;
  const taxCost = subtotal * 0.08;
  const total = subtotal + shippingCost + taxCost;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const req = ["fullName", "email", "street1", "city", "postalCode"] as const;
    if (req.some((k) => !formData[k].trim())) {
      toast.error("Please fill in all required fields");
      return;
    }

    if (!cartItems || cartItems.length === 0) {
      toast.error("Your cart is empty");
      return;
    }

    let order: { id: number; orderNumber: string };
    try {
      // Server computes all pricing from product/variant IDs — no money
      // values are sent from the client.
      // C3: the address collected here is sent, stored and linked to the order;
      // the cart is cleared in the same server transaction.
      order = await createOrderMutation.mutateAsync({
        fromCart: true,
        contactEmail: formData.email.trim(),
        shippingAddress: {
          fullName: formData.fullName.trim(),
          street1: formData.street1.trim(),
          street2: formData.street2.trim() || undefined,
          city: formData.city.trim(),
          state: formData.state.trim() || undefined,
          postalCode: formData.postalCode.trim(),
          country: formData.country.trim() || "US",
          phone: formData.phone.trim() || undefined,
        },
        items: cartItems.map((item) => ({
          productId: item.productId,
          variantId: item.variantId || undefined,
          quantity: item.quantity,
          customizationData: item.customizationData,
        })),
      });

    } catch (error: any) {
      // Only validation messages are shown to shoppers; anything else stays generic.
      const msg = error?.data?.code === "BAD_REQUEST" && error?.message ? "Couldn't place your order: " + error.message : "Failed to place order. Please try again.";
      toast.error(msg);
      return;
    }
    // The order now exists and the ordered lines left the cart. Refresh the
    // cart only after checkout so this form stays on screen while it runs.
    try {
      const checkout = await createCheckoutMutation.mutateAsync({ orderId: order.id });
      await utils.cart.getItems.invalidate();
      if (checkout.mode === "square" && checkout.checkoutUrl) {
        toast.success("Redirecting to Square checkout…");
        window.location.href = checkout.checkoutUrl;
        return;
      }
      toast.success(checkout.message ?? "Order recorded — no charge was made.");
      navigate(`/order-confirmation/${order.id}`);
    } catch {
      await utils.cart.getItems.invalidate();
      toast.error(`Order ${order.orderNumber} was saved, but payment couldn't start. You can pay from the order page.`);
      navigate(`/orders/${order.id}`);
    }
  };

  if (cartLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="animate-spin w-8 h-8" />
      </div>
    );
  }

  if (!cartItems || cartItems.length === 0) {
    return (
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-12">
          <h1 className="text-4xl font-bold mb-8">Checkout</h1>
          <div className="text-center py-12">
            <p className="text-xl text-muted-foreground mb-6">Your cart is empty</p>
            <Button onClick={() => navigate("/products")}>Continue Shopping</Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-12">
        <h1 className="text-4xl font-bold mb-8">Checkout</h1>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          {/* Checkout Form */}
          <div className="lg:col-span-2">
            <form onSubmit={handleSubmit} className="space-y-8">
              {/* Shipping Information */}
              <Card className="p-6">
                <h2 className="text-2xl font-bold mb-6">Shipping Address</h2>
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-4">
                    <Input
                      placeholder="Full Name *"
                      name="fullName"
                      maxLength={255}
                      value={formData.fullName}
                      onChange={handleInputChange}
                      required
                    />
                    <Input
                      placeholder="Email *"
                      type="email"
                      name="email"
                      maxLength={320}
                      value={formData.email}
                      onChange={handleInputChange}
                      required
                    />
                  </div>
                  <Input
                    placeholder="Phone"
                    name="phone"
                      maxLength={20}
                    value={formData.phone}
                    onChange={handleInputChange}
                  />
                  <Input
                    placeholder="Street Address *"
                    name="street1"
                      maxLength={255}
                    value={formData.street1}
                    onChange={handleInputChange}
                    required
                  />
                  <Input
                    placeholder="Apartment, suite, etc. (optional)"
                    name="street2"
                      maxLength={255}
                    value={formData.street2}
                    onChange={handleInputChange}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <Input
                      placeholder="City *"
                      name="city"
                      maxLength={100}
                      value={formData.city}
                      onChange={handleInputChange}
                      required
                    />
                    <Input
                      placeholder="State"
                      name="state"
                      maxLength={100}
                      value={formData.state}
                      onChange={handleInputChange}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <Input
                      placeholder="Postal Code *"
                      name="postalCode"
                      maxLength={20}
                      value={formData.postalCode}
                      onChange={handleInputChange}
                      required
                    />
                    <select
                      name="country"
                      value={formData.country}
                      onChange={handleInputChange}
                      className="border rounded px-3 py-2"
                    >
                      <option value="US">United States</option>
                      <option value="CA">Canada</option>
                      <option value="GB">United Kingdom</option>
                      <option value="AU">Australia</option>
                    </select>
                  </div>
                </div>
              </Card>

              {/* Payment — hosted by Square, card data never touches this site */}
              <Card className="p-6">
                <h2 className="text-2xl font-bold mb-6">Payment</h2>
                <p className="text-sm text-muted-foreground">
                  You'll be redirected to Square's secure hosted checkout to pay.
                  If Square isn't connected yet, your order is recorded in demo
                  mode and no charge is made.
                </p>
              </Card>

              <Button
                type="submit"
                size="lg"
                className="w-full"
                disabled={createOrderMutation.isPending || createCheckoutMutation.isPending}
              >
                {createOrderMutation.isPending || createCheckoutMutation.isPending ? "Processing..." : "Place Order"}
              </Button>
            </form>
          </div>

          {/* Order Summary */}
          <div>
            <Card className="p-6 sticky top-20">
              <h2 className="text-xl font-bold mb-6">Order Summary</h2>

              <div className="space-y-3 mb-6 max-h-96 overflow-y-auto">
                {cartItems.map((item) => {
                  const price = typeof item.priceAtTime === "string" 
                    ? parseFloat(item.priceAtTime) 
                    : item.priceAtTime;
                  return (
                    <div key={item.id} className="flex justify-between text-sm pb-3 border-b">
                      <span>Product {item.productId} × {item.quantity}</span>
                      <span>${(price * item.quantity).toFixed(2)}</span>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-3 mb-6">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Subtotal</span>
                  <span>${subtotal.toFixed(2)}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Shipping</span>
                  <span>{shippingCost === 0 ? "FREE" : `$${shippingCost.toFixed(2)}`}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">Tax</span>
                  <span>${taxCost.toFixed(2)}</span>
                </div>
                <div className="border-t pt-3 flex justify-between font-bold">
                  <span>Total</span>
                  <span>${total.toFixed(2)}</span>
                </div>
              </div>

              <Button
                variant="outline"
                className="w-full"
                onClick={() => navigate("/cart")}
              >
                Back to Cart
              </Button>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}

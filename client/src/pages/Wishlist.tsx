import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Heart, ShoppingCart, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { StoreShell } from "@/components/legz/StoreShell";
import { MoneyText } from "@/components/legz/MoneyText";
import { decimalToCents } from "@/components/legz/money";

export default function Wishlist() {
  const { data: wishlistItems, isLoading } = trpc.wishlist.list.useQuery();
  const removeFromWishlist = trpc.wishlist.remove.useMutation({
    onSuccess: () => {
      toast.success("Removed from wishlist");
      trpc.useUtils().wishlist.list.invalidate();
    },
  });

  const addToCart = trpc.cart.addItem.useMutation({
    onSuccess: () => {
      toast.success("Added to cart!");
    },
  });

  if (isLoading) return (<StoreShell><main className="p-8 text-center"><h1 className="text-4xl font-bold mb-2 text-foreground">My Wishlist</h1><p role="status">Loading wishlist...</p></main></StoreShell>);

  return (
    <StoreShell>
    <main className="bg-background">
      <div className="container mx-auto px-4 py-12">
        <h1 className="text-4xl font-bold mb-2 text-foreground">My Wishlist</h1>
        <p className="text-muted-foreground mb-8">Your saved favorite items</p>

        {!wishlistItems || wishlistItems.length === 0 ? (
          <Card>
            <CardContent className="pt-12 text-center">
              <Heart className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
              <p className="text-lg font-semibold mb-4">Your wishlist is empty</p>
              <Button asChild className="min-h-11">
                <a href="/products">Browse Products</a>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {wishlistItems.map((item: any) => (
              <Card key={item.id} className="hover:shadow-lg transition-shadow">
                <CardHeader>
                  <CardTitle className="text-lg">{item.productName}</CardTitle>
                  <CardDescription><MoneyText cents={decimalToCents(item.price)} fallback="Price at checkout" /></CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => addToCart.mutate({ productId: item.productId, quantity: 1 })}
                      className="flex-1 min-h-11"
                    >
                      <ShoppingCart className="mr-2 h-4 w-4" />
                      Add to Cart
                    </Button>
                    <Button
                      size="sm"
                      className="min-h-11 min-w-11"
                      aria-label={`Remove ${item.productName} from wishlist`}
                      variant="destructive"
                      onClick={() => removeFromWishlist.mutate({ productId: item.productId })}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </main>
    </StoreShell>
  );
}

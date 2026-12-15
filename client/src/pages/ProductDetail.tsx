import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { useRoute, useLocation } from "wouter";
import { Loader2, Heart } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

export default function ProductDetail() {
  const [match, params] = useRoute("/products/:id");
  const [, navigate] = useLocation();
  const productId = params?.id ? parseInt(params.id) : 0;
  const [quantity, setQuantity] = useState(1);

  const { data: product, isLoading: productLoading } = trpc.products.getById.useQuery(
    { id: productId },
    { enabled: !!productId }
  );

  const { data: variants } = trpc.products.getVariants.useQuery(
    { productId },
    { enabled: !!productId }
  );

  const addToCartMutation = trpc.cart.addItem.useMutation();
  const addToWishlistMutation = trpc.wishlist.add.useMutation();

  const handleAddToCart = async () => {
    if (!product) return;
    try {
      await addToCartMutation.mutateAsync({
        productId: product.id,
        quantity,
      });
      toast.success("Added to cart!");
    } catch (error) {
      toast.error("Failed to add to cart");
    }
  };

  const handleAddToWishlist = async () => {
    if (!product) return;
    try {
      await addToWishlistMutation.mutateAsync({
        productId: product.id,
      });
      toast.success("Added to wishlist!");
    } catch (error) {
      toast.error("Failed to add to wishlist");
    }
  };

  if (productLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="animate-spin w-8 h-8" />
      </div>
    );
  }

  if (!product) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="text-center">
          <h1 className="text-2xl font-bold mb-4">Product not found</h1>
          <Button onClick={() => navigate("/products")}>Back to Products</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto px-4 py-12">
        <Button variant="ghost" onClick={() => navigate("/products")} className="mb-6">
          ← Back to Products
        </Button>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
          {/* Product Image */}
          <div className="bg-muted h-96 rounded-lg flex items-center justify-center">
            <span className="text-muted-foreground">Product Image</span>
          </div>

          {/* Product Details */}
          <div>
            <h1 className="text-4xl font-bold mb-2">{product.name}</h1>
            <p className="text-2xl font-bold text-primary mb-6">${product.basePrice}</p>

            <p className="text-muted-foreground mb-6">{product.description}</p>

            {/* Variants */}
            {variants && variants.length > 0 && (
              <div className="mb-6">
                <h3 className="font-semibold mb-3">Options</h3>
                <div className="grid grid-cols-2 gap-3">
                  {variants.map((variant) => (
                    <Card key={variant.id} className="p-3 cursor-pointer hover:border-primary">
                      <p className="font-medium">{variant.name}</p>
                      {variant.color && <p className="text-sm text-muted-foreground">{variant.color}</p>}
                      {variant.size && <p className="text-sm text-muted-foreground">{variant.size}</p>}
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {/* Quantity */}
            <div className="mb-6">
              <label className="block font-semibold mb-2">Quantity</label>
              <div className="flex items-center gap-3">
                <Button
                  variant="outline"
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                >
                  −
                </Button>
                <span className="w-12 text-center font-semibold">{quantity}</span>
                <Button variant="outline" onClick={() => setQuantity(quantity + 1)}>
                  +
                </Button>
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-3">
              <Button
                size="lg"
                className="flex-1"
                onClick={handleAddToCart}
                disabled={addToCartMutation.isPending}
              >
                {addToCartMutation.isPending ? "Adding..." : "Add to Cart"}
              </Button>
              <Button
                size="lg"
                variant="outline"
                onClick={handleAddToWishlist}
                disabled={addToWishlistMutation.isPending}
              >
                <Heart className="w-5 h-5" />
              </Button>
            </div>

            {/* Product Info */}
            <div className="mt-8 pt-8 border-t">
              <h3 className="font-semibold mb-4">Product Details</h3>
              <ul className="space-y-2 text-sm">
                <li><span className="font-medium">Category:</span> {product.category}</li>
                <li><span className="font-medium">Customizable:</span> {product.isCustomizable ? "Yes" : "No"}</li>
                <li><span className="font-medium">SKU:</span> {product.sku}</li>
              </ul>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

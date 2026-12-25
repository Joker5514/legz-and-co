import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Loader2, Sparkles, Zap, Heart, Share2 } from "lucide-react";
import { getLoginUrl } from "@/const";
import { BRAND } from "@shared/brand";
import { BrandName, GoldLegzText } from "@/components/legz/BrandName";

export default function Home() {
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const { data: products, isLoading: productsLoading } = trpc.products.list.useQuery({ limit: 6 });

  if (authLoading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="animate-spin w-8 h-8" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Navigation */}
      <nav className="border-b border-gold/20 sticky top-0 bg-background/90 backdrop-blur z-50">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          {/* No small header logo on home (Randy, Dec 25): the large hero
              logo below is the one logo on this page. */}
          <span className="tracking-[0.25em] uppercase text-xs text-muted-foreground">Custom Apparel &amp; Design</span>
          <div className="flex items-center gap-4">
            {isAuthenticated ? (
              <>
                <Button variant="ghost" onClick={() => navigate("/products")}>
                  Shop
                </Button>
                <Button variant="ghost" onClick={() => navigate("/dashboard")}>
                  Dashboard
                </Button>
                <Button variant="ghost" onClick={() => navigate("/cart")}>
                  Cart
                </Button>
                {user?.role === "management_admin" && (
                  <Button variant="ghost" onClick={() => navigate("/owner")}>
                    Admin
                  </Button>
                )}
                {user?.role === "super_admin" && (
                  <Button variant="ghost" onClick={() => navigate("/owner")}>
                    Super Admin
                  </Button>
                )}
              </>
            ) : (
              <Button onClick={() => (window.location.href = getLoginUrl())}>
                Sign In
              </Button>
            )}
          </div>
        </div>
      </nav>

      <main>
      {/* Hero Section — premium black/gold, Anatomy of a Tee */}
      <section className="premium-hero sparkle-field border-b border-gold/20">
        <div className="container mx-auto px-4 py-20 md:py-28 text-center">
          <img src={BRAND.logoDark} alt="Legz and Co — diamond crown logo" className="h-36 md:h-48 w-auto mx-auto mb-8 drop-shadow-[0_10px_40px_rgba(212,175,55,0.35)]" />
          <p className="tracking-[0.35em] uppercase text-xs md:text-sm text-gold-bright mb-4">The Anatomy of a Tee</p>
          <h1 className="text-5xl md:text-7xl font-bold mb-6 leading-tight text-gold-gradient">
            {BRAND.tagline}
          </h1>
          <p className="text-lg md:text-xl text-muted-foreground mb-10 max-w-2xl mx-auto">
            Custom apparel &amp; design, made to order. Describe it, generate it, wear it — pressed for the few.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Button size="lg" onClick={() => navigate("/products")}>
              Start Shopping
            </Button>
            <Button size="lg" variant="outline" className="border-gold/50 text-gold-bright" onClick={() => navigate("/design-generator")}>
              <Sparkles className="w-4 h-4" /> Design with AI
            </Button>
            <Button size="lg" variant="outline" className="border-gold/50 text-gold-bright" onClick={() => navigate("/about")}>
              Meet the Owner
            </Button>
          </div>
          <div className="gold-rule max-w-md mx-auto mt-14" aria-hidden="true" />
          <p className="mt-6 text-xs tracking-[0.25em] uppercase text-muted-foreground">01 The blank · 02 The ink · 03 The crown · 04 Pressed for the few</p>
        </div>
      </section>

      {/* Features Section */}
      <section className="py-16 border-b">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl md:text-4xl font-bold mb-12 text-center"><GoldLegzText text="Why Choose Legz and Co" /></h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <Card className="p-6">
              <Sparkles className="w-8 h-8 mb-4 text-primary" />
              <h3 className="text-xl font-semibold mb-2">AI-Powered Design</h3>
              <p className="text-muted-foreground">
                Generate custom designs with AI or use our intuitive design builder.
              </p>
            </Card>
            <Card className="p-6">
              <Zap className="w-8 h-8 mb-4 text-primary" />
              <h3 className="text-xl font-semibold mb-2">Made To Order</h3>
              <p className="text-muted-foreground">
                Your size, color and name are saved on the order and checked before it's made.
              </p>
            </Card>
            <Card className="p-6">
              <Heart className="w-8 h-8 mb-4 text-primary" />
              <h3 className="text-xl font-semibold mb-2">Add Your Name</h3>
              <p className="text-muted-foreground">
                Personalize customizable pieces with a name — required-name checkout means it can't be lost.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Featured Products */}
      <section className="py-16 border-b">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl md:text-4xl font-bold mb-12 text-gold-gradient">Featured Products</h2>

          {productsLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="animate-spin w-8 h-8" />
            </div>
          ) : products && products.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {products.map((product) => (
                <Card
                  key={product.id}
                  className="overflow-hidden cursor-pointer hover:shadow-lg transition-shadow"
                  onClick={() => navigate(`/products/${product.id}`)}
                >
                  {product.imageUrl ? (
                    <img src={product.imageUrl} alt={product.name} className="h-48 w-full object-cover" loading="lazy" />
                  ) : (
                    <div className="bg-muted h-48 flex items-center justify-center" aria-hidden="true">
                      <span className="text-muted-foreground"><BrandName variant="and" /></span>
                    </div>
                  )}
                  <div className="p-4">
                    <h3 className="text-lg font-semibold mb-2">{product.name}</h3>
                    <p className="text-sm text-muted-foreground mb-4 line-clamp-2">
                      {product.description}
                    </p>
                    <div className="flex items-center justify-between">
                      <span className="text-2xl font-bold">${product.basePrice}</span>
                      <Button size="sm">View</Button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          ) : (
            <div className="text-center py-12">
              <p className="text-muted-foreground mb-4">No products available yet. Check back soon!</p>
            </div>
          )}

          <div className="text-center mt-12">
            <Button size="lg" variant="outline" onClick={() => navigate("/products")}>
              View All Products
            </Button>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="py-20 premium-hero sparkle-field border-y border-gold/20">
        <div className="container mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-4">Ready to Create?</h2>
          <p className="text-lg mb-8 opacity-90">
            Pick a design, choose your size and color, and make it yours.
          </p>
          {isAuthenticated ? (
            <Button size="lg" onClick={() => navigate("/products")}>
              Start Designing
            </Button>
          ) : (
            <Button size="lg" onClick={() => (window.location.href = getLoginUrl())}>
              Sign In to Start
            </Button>
          )}
        </div>
      </section>

      </main>

      {/* Footer */}
      <footer className="border-t border-gold/20 py-10 bg-black/40">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
            <div>
              <h4 className="font-semibold mb-4">Shop</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/products" className="hover:text-foreground">Products</a></li>
                <li><a href="/shop" className="hover:text-foreground">Shop all</a></li>
                <li><a href="/reviews" className="hover:text-foreground">Reviews</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Support</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/help" className="hover:text-foreground">Help Center</a></li>
                <li><a href="/contact" className="hover:text-foreground">Contact</a></li>
                <li><a href="/policies" className="hover:text-foreground">Pickup, delivery &amp; shipping</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Company</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/about" className="hover:text-foreground">Meet the Owner</a></li>
                <li><a href="/orders" className="hover:text-foreground">My orders</a></li>
                <li><a href="/cart" className="hover:text-foreground">Cart</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Legal</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/policies" className="hover:text-foreground">Privacy</a></li>
                <li><a href="/policies" className="hover:text-foreground">Terms</a></li>
                <li><a href="/policies" className="hover:text-foreground">Policies</a></li>
              </ul>
            </div>
          </div>
          <div className="border-t pt-8 text-center text-sm text-muted-foreground">
            <img src={BRAND.logoDark} alt="Legz and Co" className="h-16 w-auto mx-auto mb-4" /><p>&copy; 2026 <BrandName variant="and" />. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

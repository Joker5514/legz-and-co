import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { useLocation } from "wouter";
import { Loader2, Sparkles, Zap, Heart, Share2 } from "lucide-react";
import { getLoginUrl } from "@/const";
import { BRAND } from "@shared/brand";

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
      <nav className="border-b sticky top-0 bg-background/95 backdrop-blur z-50">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3"><img src={BRAND.logoLight} alt="Legz and Co" className="h-12 w-auto" /><span className="text-2xl font-bold">{BRAND.name}</span></div>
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
                  <Button variant="ghost" onClick={() => navigate("/admin/management")}>
                    Admin
                  </Button>
                )}
                {user?.role === "super_admin" && (
                  <Button variant="ghost" onClick={() => navigate("/admin/super")}>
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

      {/* Hero Section */}
      <section className="py-20 md:py-32 border-b">
        <div className="container mx-auto px-4">
          <div className="max-w-3xl">
            <h1 className="text-5xl md:text-6xl font-bold mb-6 leading-tight">
              {BRAND.tagline}
            </h1>
            <p className="text-xl text-muted-foreground mb-8">
              Legz and Co — custom apparel & design from Mobile, Alabama. Design your perfect shirt, we press it for the few.
            </p>
            <div className="flex flex-col sm:flex-row gap-4">
              <Button size="lg" onClick={() => navigate("/products")}>
                Start Shopping
              </Button>
              <Button size="lg" variant="outline">
                Learn More
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section className="py-16 border-b">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl font-bold mb-12 text-center">Why Choose Legz and Co</h2>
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
              <h3 className="text-xl font-semibold mb-2">Fast Production</h3>
              <p className="text-muted-foreground">
                From order to doorstep in days. Premium quality, every time.
              </p>
            </Card>
            <Card className="p-6">
              <Heart className="w-8 h-8 mb-4 text-primary" />
              <h3 className="text-xl font-semibold mb-2">Loyalty Rewards</h3>
              <p className="text-muted-foreground">
                Earn points on every purchase and unlock exclusive rewards.
              </p>
            </Card>
          </div>
        </div>
      </section>

      {/* Featured Products */}
      <section className="py-16 border-b">
        <div className="container mx-auto px-4">
          <h2 className="text-3xl font-bold mb-12">Featured Products</h2>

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
                  <div className="bg-muted h-48 flex items-center justify-center">
                    <span className="text-muted-foreground">Product Image</span>
                  </div>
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
      <section className="py-16 bg-primary text-primary-foreground">
        <div className="container mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-4">Ready to Create?</h2>
          <p className="text-lg mb-8 opacity-90">
            Join thousands of customers who have created their perfect custom shirts.
          </p>
          {isAuthenticated ? (
            <Button size="lg" variant="secondary" onClick={() => navigate("/products")}>
              Start Designing
            </Button>
          ) : (
            <Button size="lg" variant="secondary" onClick={() => (window.location.href = getLoginUrl())}>
              Sign In to Start
            </Button>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t py-8 bg-muted/50">
        <div className="container mx-auto px-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
            <div>
              <h4 className="font-semibold mb-4">Shop</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="#" className="hover:text-foreground">Products</a></li>
                <li><a href="#" className="hover:text-foreground">Bundles</a></li>
                <li><a href="#" className="hover:text-foreground">Sale</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Support</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="#" className="hover:text-foreground">Help Center</a></li>
                <li><a href="#" className="hover:text-foreground">Contact</a></li>
                <li><a href="#" className="hover:text-foreground">Shipping</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Company</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="#" className="hover:text-foreground">About</a></li>
                <li><a href="#" className="hover:text-foreground">Blog</a></li>
                <li><a href="#" className="hover:text-foreground">Careers</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Legal</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="#" className="hover:text-foreground">Privacy</a></li>
                <li><a href="#" className="hover:text-foreground">Terms</a></li>
                <li><a href="#" className="hover:text-foreground">Cookies</a></li>
              </ul>
            </div>
          </div>
          <div className="border-t pt-8 text-center text-sm text-muted-foreground">
            <img src={BRAND.logoLight} alt="Legz and Co" className="h-16 w-auto mx-auto mb-4" /><p>&copy; 2026 Legz and Co. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

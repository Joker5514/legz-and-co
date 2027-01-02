import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { trpc } from "@/lib/trpc";
import { Link, useLocation } from "wouter";
import { Loader2, Sparkles, Zap, Heart, Share2 } from "lucide-react";
import { getLoginUrl } from "@/const";
import { BRAND } from "@shared/brand";
import { BrandName, GoldLegzText } from "@/components/legz/BrandName";
import { MoneyText } from "@/components/legz/MoneyText";
import { decimalToCents } from "@/components/legz/money";
import { stagingCatalog } from "@shared/conewCatalog";
import { useBrandLogo } from "@/components/legz/AppearanceProvider";

export default function Home() {
  const logoSrc = useBrandLogo();
  const { user, loading: authLoading, isAuthenticated } = useAuth();
  const [, navigate] = useLocation();
  const { data: liveProducts, isLoading: productsLoading } = trpc.products.list.useQuery({ limit: 6 }, { retry: false });
  // Never block the page on auth, and never show an empty featured row
  // while the live catalog is empty/unreachable: fall back to the real
  // staging designs (preview links, ordering opens at launch).
  const stagingFallback = !productsLoading && (!liveProducts || liveProducts.length === 0);
  const products = (stagingFallback ? stagingCatalog.slice(0, 6) : liveProducts ?? []) as Array<any>;

  return (
    <div className="min-h-screen bg-background">
      {/* Navigation */}
      <nav className="border-b border-gold/20 sticky top-0 bg-background/90 backdrop-blur z-50">
        <div className="container mx-auto px-4 h-16 flex items-center justify-between">
          {/* No small header logo on home (Randy, Dec 25): the large hero
              logo below is the one logo on this page. */}
          <span className="hidden min-[420px]:block tracking-[0.25em] uppercase text-xs text-muted-foreground">Custom Apparel &amp; Design</span>
          <div className="ml-auto flex items-center gap-1 sm:gap-4">
            {authLoading ? (
              <>
                <Button variant="ghost" className="min-h-11 px-3 sm:px-4" onClick={() => navigate("/products")}>Shop</Button>
                <Button variant="ghost" className="min-h-11 px-3 sm:px-4" onClick={() => navigate("/cart")}>Cart</Button>
                <span role="status" aria-label="Checking sign-in" className="inline-flex min-h-11 items-center px-2">
                  <Loader2 className="animate-spin motion-reduce:animate-none w-5 h-5" aria-hidden="true" />
                </span>
              </>
            ) : isAuthenticated ? (
              <>
                <Button variant="ghost" className="min-h-11 px-3 sm:px-4" onClick={() => navigate("/products")}>
                  Shop
                </Button>
                <Button variant="ghost" className="min-h-11 px-3 sm:px-4 hidden sm:inline-flex" onClick={() => navigate("/dashboard")}>
                  Dashboard
                </Button>
                <Button variant="ghost" className="min-h-11 px-3 sm:px-4" onClick={() => navigate("/cart")}>
                  Cart
                </Button>
                {user?.role === "management_admin" && (
                  <Button variant="ghost" className="min-h-11 px-3 sm:px-4 hidden md:inline-flex" onClick={() => navigate("/owner")}>
                    Admin
                  </Button>
                )}
                {user?.role === "super_admin" && (
                  <Button variant="ghost" className="min-h-11 px-3 sm:px-4 hidden md:inline-flex" onClick={() => navigate("/owner")}>
                    Super Admin
                  </Button>
                )}
              </>
            ) : (
              <Button className="min-h-11" onClick={() => (window.location.href = getLoginUrl())}>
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
          <img src={logoSrc} alt="Legz and Co — diamond crown logo" className="h-36 md:h-48 w-auto mx-auto mb-8 drop-shadow-[0_10px_40px_rgba(212,175,55,0.35)]" />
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
            <div className="flex items-center justify-center py-12" role="status">
              <Loader2 className="animate-spin motion-reduce:animate-none w-8 h-8" aria-hidden="true" />
              <span className="sr-only">Loading featured products…</span>
            </div>
          ) : (
            <>
              {stagingFallback && (
                <p className="text-center text-muted-foreground mb-8" role="status">
                  Staging preview — these real designs are staged for owner approval; ordering opens at launch.
                </p>
              )}
              <ul className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {products.map((product) => {
                  const href = product.id < 0 && product.slug ? `/products/preview-${product.slug}` : `/products/${product.id}`;
                  return (
                    <li key={product.id}>
                      <Card className="overflow-hidden hover:shadow-lg transition-shadow h-full">
                        <Link href={href} className="block focus-visible:outline-2" aria-label={`View ${product.name}`}>
                          {product.imageUrl ? (
                            <img src={product.imageUrl} alt={product.name} className="h-56 w-full object-contain bg-black/40" loading="lazy" />
                          ) : (
                            <div className="bg-muted h-56 flex items-center justify-center" aria-hidden="true">
                              <span className="text-muted-foreground"><BrandName variant="and" /></span>
                            </div>
                          )}
                        </Link>
                        <div className="p-4">
                          <h3 className="text-lg font-semibold mb-2">
                            <Link href={href} className="inline-flex min-h-11 items-center hover:underline">{product.name}</Link>
                          </h3>
                          <p className="text-sm text-muted-foreground mb-4 line-clamp-2">{product.description}</p>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-2xl font-bold"><MoneyText cents={decimalToCents(product.basePrice)} fallback="Price at launch" /></span>
                            <Button size="sm" className="min-h-11" asChild>
                              <Link href={href} aria-label={`View ${product.name}`}>View</Link>
                            </Button>
                          </div>
                        </div>
                      </Card>
                    </li>
                  );
                })}
              </ul>
            </>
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
                <li><a href="/products" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Products</a></li>
                <li><a href="/shop" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Shop all</a></li>
                <li><a href="/reviews" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Reviews</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Support</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/help" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Help Center</a></li>
                <li><a href="/contact" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Contact</a></li>
                <li><a href="/policies" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Pickup, delivery &amp; shipping</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Company</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/about" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Meet the Owner</a></li>
                <li><a href="/orders" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">My orders</a></li>
                <li><a href="/cart" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Cart</a></li>
              </ul>
            </div>
            <div>
              <h4 className="font-semibold mb-4">Legal</h4>
              <ul className="space-y-2 text-sm text-muted-foreground">
                <li><a href="/policies" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Privacy</a></li>
                <li><a href="/policies" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Terms</a></li>
                <li><a href="/policies" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline">Policies</a></li>
              </ul>
            </div>
          </div>
          <div className="border-t pt-8 text-center text-sm text-muted-foreground">
            <img src={logoSrc} alt="Legz and Co" className="h-16 w-auto mx-auto mb-4" /><p>&copy; 2026 <BrandName variant="and" />. All rights reserved.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

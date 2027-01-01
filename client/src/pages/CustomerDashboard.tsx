import { Link } from "wouter";
import { StoreHeader } from "@/components/legz/StoreHeader";
import { StoreFooter } from "@/components/legz/StoreFooter";
import { SignInCta } from "@/components/legz/SignInCta";
import { useAuth } from "@/_core/hooks/useAuth";

/** Customer home: real links only (was a "Coming Soon" dead end). */
export default function CustomerDashboard() {
  const { user, isAuthenticated, loading } = useAuth();
  const isOwner = ["management_admin", "super_admin"].includes((user as any)?.role);
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <StoreHeader />
      <main className="mx-auto max-w-[880px] px-4 pb-16 pt-8 sm:px-10">
        <h1 className="legz-h1 legz-gradient-text">{user?.name ? "Hi, " + user.name : "Your account"}</h1>
        {!loading && !isAuthenticated ? (
          <div className="legz-card mt-6 flex flex-wrap items-center gap-3">
            <p className="legz-muted flex-1">Sign in to see your orders, cart and wishlist.</p>
            <SignInCta label="Sign in" />
          </div>
        ) : (
          <nav className="grid gap-3 mt-6 sm:grid-cols-2" aria-label="Your account">
            <Link href="/orders" className="legz-btn legz-btn--primary legz-btn--lg">My orders / track</Link>
            <Link href="/cart" className="legz-btn legz-btn--secondary legz-btn--lg">My cart</Link>
            <Link href="/products" className="legz-btn legz-btn--secondary legz-btn--lg">Shop</Link>
            <Link href="/wishlist" className="legz-btn legz-btn--secondary legz-btn--lg">Wishlist</Link>
            <Link href="/profile" className="legz-btn legz-btn--secondary legz-btn--lg">Profile</Link>
            <Link href="/support" className="legz-btn legz-btn--secondary legz-btn--lg">Help &amp; contact</Link>
            {isOwner && <Link href="/owner" className="legz-btn legz-btn--secondary legz-btn--lg">Your store (owner)</Link>}
          </nav>
        )}
      </main>
      <StoreFooter />
    </div>
  );
}

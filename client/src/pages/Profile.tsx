import { useAuth } from "@/_core/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { User, LogOut } from "lucide-react";
import { Link } from "wouter";
import { toast } from "sonner";
import { SignInCta } from "@/components/legz/SignInCta";
import { StoreShell } from "@/components/legz/StoreShell";

/**
 * Profile: read-only account facts from the signed-in session plus real
 * links. There is no profile-update endpoint, so no fake edit/save —
 * name/email come from the sign-in provider.
 */
export default function Profile() {
  const { user, logout, isAuthenticated, loading } = useAuth();

  const handleLogout = async () => {
    await logout();
    toast.success("Logged out successfully");
  };

  if (!loading && !isAuthenticated) {
    return (
      <StoreShell>
      <main className="bg-background">
        <div className="container mx-auto px-4 py-12 max-w-xl">
          <h1 className="text-4xl font-bold mb-2 text-foreground">My Profile</h1>
          <p className="text-muted-foreground mb-8">
            Sign in to see your account and orders. You can track an order
            without an account on the{" "}
            <Link href="/track" className="underline inline-flex min-h-11 items-center">tracking page</Link>.
          </p>
          <SignInCta label="Sign in" />
        </div>
      </main>
      </StoreShell>
    );
  }

  return (
    <StoreShell>
    <main className="bg-background">
      <div className="container mx-auto px-4 py-12">
        <h1 className="text-4xl font-bold mb-2 text-foreground">My Profile</h1>
        <p className="text-muted-foreground mb-8">Your account information</p>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-1">
            <Card>
              <CardContent className="pt-6 text-center">
                <div className="w-20 h-20 bg-gradient-to-br from-primary to-secondary rounded-full mx-auto mb-4 flex items-center justify-center">
                  <User className="w-10 h-10 text-white" />
                </div>
                <h2 className="text-xl font-bold text-foreground mb-1">{user?.name || "User"}</h2>
                <p className="text-sm text-muted-foreground mb-4">{user?.email}</p>
                <div className="space-y-2">
                  <Button variant="outline" className="w-full min-h-11" asChild>
                    <Link href="/orders">View Orders</Link>
                  </Button>
                  <Button variant="outline" className="w-full min-h-11" asChild>
                    <Link href="/track">Track an order</Link>
                  </Button>
                  <Button variant="outline" className="w-full min-h-11" asChild>
                    <Link href="/wishlist">Wishlist</Link>
                  </Button>
                  <Button variant="outline" className="w-full min-h-11" asChild>
                    <Link href="/support">Help &amp; contact</Link>
                  </Button>
                  <Button variant="destructive" className="w-full min-h-11" onClick={handleLogout}>
                    <LogOut className="mr-2 h-4 w-4" />
                    Logout
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-2">
            <Card>
              <CardHeader>
                <CardTitle>Account Information</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <p className="text-sm font-medium text-foreground">Full Name</p>
                  <p className="mt-2 text-foreground font-medium">{user?.name || "Not provided"}</p>
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">Email Address</p>
                  <p className="mt-2 text-foreground font-medium">{user?.email || "Not provided"}</p>
                </div>
                <p className="text-sm text-muted-foreground">
                  Your name and email come from how you sign in, so they can't
                  be edited here. Need a different email on an order? Contact
                  the store with your order number and we'll help.
                </p>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </main>
    </StoreShell>
  );
}

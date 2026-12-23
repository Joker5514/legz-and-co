import { Link } from "wouter";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "@/_core/hooks/useAuth";
import { AdminSidebar } from "./AdminSidebar";
import { SignInCta } from "./SignInCta";

const ADMIN_ROLES = ["management_admin", "super_admin"];

/** Owner page frame: gold-on-black backdrop, AdminSidebar, admin-only gate. */
export function OwnerShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const isAdmin = !!user && ADMIN_ROLES.includes((user as any).role);

  if (loading) {
    return (
      <div className="legz-scope legz-backdrop min-h-screen flex items-center justify-center" aria-busy="true">
        <p className="legz-muted">Checking owner access…</p>
      </div>
    );
  }
  if (!isAdmin) {
    return (
      <main className="legz-scope legz-backdrop min-h-screen flex items-center justify-center p-6">
        <div className="legz-card legz-state legz-state--error max-w-md" role="alert">
          <span className="legz-state__icon" aria-hidden="true"><ShieldAlert className="h-6 w-6" /></span>
          <h1 className="legz-h3">Access denied</h1>
          <p className="legz-muted">Owner tools need the store owner account. Sign in with that account, or head back to the store.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <SignInCta label="Sign in as owner" />
            <Link href="/" className="legz-btn legz-btn--secondary">Go to the store</Link>
          </div>
        </div>
      </main>
    );
  }
  const signOut = () => { void logout(); };
  return (
    <div className="legz-scope legz-backdrop legz-owner min-h-screen">
      <AdminSidebar onSignOut={signOut} userName={user?.name} />
      <main className="legz-owner__main" id="main">{children}</main>
    </div>
  );
}

export default OwnerShell;

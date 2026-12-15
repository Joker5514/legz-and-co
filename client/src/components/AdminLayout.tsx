import { OwnerShell } from "@/components/legz/OwnerShell";

/**
 * Admin frame. Delegates to the LEGZ OwnerShell (AdminSidebar with count
 * badges, admin-only gate, sign-out) so every admin page shares one sidebar
 * (audit L4).
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <OwnerShell>{children}</OwnerShell>;
}

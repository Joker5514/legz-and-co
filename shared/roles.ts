/**
 * Legz & Co admin roles — two logins (Randy, Dec 25 2026).
 *
 * DB role values stay as-is for compatibility:
 *   management_admin = Owner (Heather)   — runs the store
 *   super_admin      = Developer (Randy) — everything + tech/danger zone
 *   user             = customer
 *
 * Server routers enforce this matrix; UI hiding is only a courtesy.
 */
export type AdminRole = "management_admin" | "super_admin";
export type RoleLabel = "Owner" | "Developer";

export const ROLE_LABELS: Record<AdminRole, RoleLabel> = {
  management_admin: "Owner",
  super_admin: "Developer",
};

export function roleLabel(role: string | null | undefined): RoleLabel | null {
  return role === "management_admin" || role === "super_admin" ? ROLE_LABELS[role] : null;
}

export const PERMISSIONS = [
  "store.settings", "products.pricing", "orders.manage", "orders.refund",
  "appearance.edit", "publish.control", "modules.toggle", "modules.auto",
  "square.connect", "square.import", "support.manage", "blog.manage",
  "modules.credentials", "diagnostics.view", "env.health", "danger.zone",
  "payments.held_events", "payments.kill_switch", "square.disconnect",
  "products.hard_delete", "publish.history", "pos.sell", "pos.devices",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Developer-only permissions. Owner gets everything else in PERMISSIONS. */
export const DEVELOPER_ONLY: ReadonlySet<Permission> = new Set<Permission>([
  "modules.auto", "modules.credentials", "diagnostics.view", "env.health",
  "danger.zone", "payments.held_events", "payments.kill_switch",
  "square.disconnect", "products.hard_delete", "publish.history", "pos.devices",
]);

export function can(role: string | null | undefined, permission: Permission): boolean {
  if (role === "super_admin") return true;
  if (role === "management_admin") return !DEVELOPER_ONLY.has(permission);
  return false;
}

/** Which DB role an openId gets from env assignment. Developer wins ties. */
export function roleForOpenId(
  openId: string,
  env: { developerOpenId?: string; storeOwnerOpenId?: string; legacyOwnerOpenId?: string },
): AdminRole | null {
  if (!openId) return null;
  const developer = env.developerOpenId || env.legacyOwnerOpenId || "";
  if (developer && openId === developer) return "super_admin";
  if (env.storeOwnerOpenId && openId === env.storeOwnerOpenId) return "management_admin";
  return null;
}

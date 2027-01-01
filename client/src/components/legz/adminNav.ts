import { Blocks, Boxes, Diamond, Flag, Home, Inbox, LayoutDashboard, Megaphone, Nfc, Palette, Power, ScrollText, Settings2, Shirt, Store, Truck, Users, type LucideIcon } from "lucide-react";

export type BadgeKey = "orders" | "inbox" | "escalations" | "social";
export type NavCounts = Partial<Record<BadgeKey, number>>;

export type AdminNavItem = {
  key: string;
  label: string;
  /** Short label for the mobile tab bar. */
  short?: string;
  href: string;
  icon: LucideIcon;
  badge?: BadgeKey;
  /** Shown in the mobile bottom bar (the rest live under "More"). */
  tab?: boolean;
  /** Admin pages that still run on mock data (audit L1/L2). */
  demo?: boolean;
};

export const COMMAND_CENTER = "/admin/command-center";

/** Owner Simple Mode (Heather's default): plain English only. */
export const OWNER_NAV: AdminNavItem[] = [
  { key: "home", label: "Your store", short: "Home", href: "/owner", icon: Home, tab: true },
  { key: "orders", label: "Orders", href: "/admin/orders", icon: Boxes, badge: "orders", tab: true },
  { key: "products", label: "Products & prices", short: "Products", href: "/owner/products", icon: Shirt, tab: true },
  { key: "sell", label: "Sell in person", short: "Sell", href: "/owner/sell", icon: Nfc, tab: true },
  { key: "switch", label: "Switch my store", short: "Switch", href: "/owner/switch", icon: Store },
  { key: "appearance", label: "Store look", short: "Look", href: "/owner/appearance", icon: Palette },
  // Owner runs modules OFF/DRAFT + blog (docs/ROLES.md); AUTO + credentials stay Developer-only, enforced server-side.
  { key: "modules", label: "Modules & plug-ins", href: "/admin/modules", icon: Blocks },
  { key: "inbox", label: "Messages", href: COMMAND_CENTER + "#inbox", icon: Inbox, badge: "inbox" },
];

/** Tech/Admin (Randy, super_admin only — sidebar hides it for Heather;
 * the server enforces hard-delete/history/role split regardless). */
export const TECH_NAV: AdminNavItem[] = [
  { key: "command", label: "Command center", href: COMMAND_CENTER, icon: Diamond },
  { key: "escalations", label: "Escalations", href: COMMAND_CENTER + "#escalations", icon: Flag, badge: "escalations" },
  { key: "social", label: "Social", href: COMMAND_CENTER + "#social", icon: Megaphone, badge: "social" },
  { key: "modes", label: "Settings & modes", href: COMMAND_CENTER + "#modes", icon: Settings2 },
  { key: "kill", label: "Kill switches", href: "/admin/kill-switches", icon: Power },
];

export const MORE_NAV: AdminNavItem[] = [
  { key: "dashboard", label: "Dashboard", href: "/admin", icon: LayoutDashboard },
  { key: "customers", label: "Customers", href: "/admin/customers", icon: Users },
  { key: "fulfillment", label: "Fulfillment", href: "/admin/fulfillment", icon: Truck },
  { key: "audit", label: "Audit logs", href: "/admin/audit-logs", icon: ScrollText },
];

export function splitHref(href: string): { path: string; hash: string } {
  const i = href.indexOf("#");
  return i < 0 ? { path: href, hash: "" } : { path: href.slice(0, i), hash: href.slice(i) };
}

/** Exactly one item is active: hash items match path + hash, plain items match the path with no hash. */
export function isNavActive(href: string, path: string, hash = ""): boolean {
  const t = splitHref(href);
  if (t.path !== path) return false;
  if (t.hash) return t.hash === hash;
  return ![...OWNER_NAV, ...TECH_NAV].some((i) => { const s = splitHref(i.href); return s.path === path && s.hash && s.hash === hash; });
}

const n = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : undefined);

/** Badge counts from real server data only; anything missing simply shows no badge. */
export function navCounts(
  cc?: { counts?: { awaiting?: number; escalations?: number; postsAwaiting?: number } } | null,
  summary?: { awaitingFulfilment?: number } | null,
): NavCounts {
  return { orders: n(summary?.awaitingFulfilment), inbox: n(cc?.counts?.awaiting), escalations: n(cc?.counts?.escalations), social: n(cc?.counts?.postsAwaiting) };
}

export function badgeText(count: number | undefined): string | null {
  if (!count || count <= 0) return null;
  return count > 99 ? "99+" : String(count);
}

export function badgeLabel(key: BadgeKey, count: number | undefined): string | null {
  if (!count || count <= 0) return null;
  const what = { orders: "to fulfil", inbox: "awaiting approval", escalations: "open", social: "posts awaiting approval" }[key];
  return count + " " + what;
}

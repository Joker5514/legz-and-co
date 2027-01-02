import { useState } from "react";
import { Link, useLocation } from "wouter";
import { CirclePause, CirclePlay, LogOut, MoreHorizontal, Store } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { BRAND } from "@shared/brand";
import { roleLabel } from "@shared/roles";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { cn } from "@/lib/utils";
import { MORE_NAV, OWNER_NAV, TECH_NAV, badgeLabel, badgeText, isNavActive, navCounts, splitHref, type AdminNavItem, type NavCounts } from "./adminNav";
import { scrollToHash, useLocationHash } from "./useLocationHash";
import { useBrandLogo } from "./AppearanceProvider";

function useNavGo() {
  const [path, navigate] = useLocation();
  return (e: React.MouseEvent, href: string, after?: () => void) => {
    const t = splitHref(href);
    if (!t.hash) { after?.(); return; } // plain links: wouter Link handles it
    e.preventDefault();
    if (t.path === path) {
      if (window.location.hash === t.hash) scrollToHash(t.hash);
      else window.location.hash = t.hash; // native jump + hashchange
    } else {
      navigate(href);
      window.dispatchEvent(new Event("hashchange"));
    }
    after?.();
  };
}

function Badge({ item, counts }: { item: AdminNavItem; counts: NavCounts }) {
  if (!item.badge) return null;
  const txt = badgeText(counts[item.badge]);
  if (!txt) return null;
  return <span className="legz-navbadge legz-num" aria-label={badgeLabel(item.badge, counts[item.badge]) ?? undefined}>{txt}</span>;
}

function PaymentsStatus({ paused }: { paused: boolean | undefined }) {
  if (paused === undefined) return null;
  const Icon = paused ? CirclePause : CirclePlay;
  return (
    <Link href="/admin/kill-switches" className="legz-side__pay">
      <span className="legz-eyebrow" style={{ letterSpacing: ".18em" }}>Payments</span>
      <span className={cn("legz-badge", paused ? "legz-badge--bad" : "legz-badge--ok")}>
        <Icon className="h-3.5 w-3.5" aria-hidden="true" />{paused ? "PAUSED" : "LIVE"}
      </span>
    </Link>
  );
}

/** Owner navigation: sticky sidebar from lg up, bottom tab bar + "More" sheet below that. Count badges come from real data only. */
export function AdminSidebar({ onSignOut, userName }: { onSignOut?: () => void; userName?: string | null }) {
  const logoSrc = useBrandLogo();
  const [path] = useLocation();
  const hash = useLocationHash();
  const go = useNavGo();
  const [moreOpen, setMoreOpen] = useState(false);
  const { user } = useAuth();
  const isSuper = (user as any)?.role === "super_admin";
  const cc = trpc.ops.commandCenter.useQuery(undefined, { retry: false, staleTime: 60_000, refetchOnWindowFocus: false, enabled: isSuper });
  const summary = trpc.admin.summary.useQuery(undefined, { retry: false, staleTime: 60_000, refetchOnWindowFocus: false });
  const counts = navCounts(cc.data as any, summary.data as any);
  const paused = cc.data ? Boolean((cc.data as any).paymentsPaused) : undefined;

  const item = (i: AdminNavItem, variant: "side" | "tab" | "sheet") => {
    const active = isNavActive(i.href, path, hash);
    const Icon = i.icon;
    return (
      <Link key={i.key} href={i.href} aria-current={active ? "page" : undefined}
        className={cn(variant === "tab" ? "legz-tab" : "legz-nav", active && "is-active")}
        onClick={(e: React.MouseEvent) => go(e, i.href, variant === "sheet" ? () => setMoreOpen(false) : undefined)}>
        <Icon className={variant === "tab" ? "h-5 w-5" : "h-4 w-4"} aria-hidden="true" />
        <span className="legz-nav__label">{variant === "tab" ? i.short ?? i.label : i.label}</span>
        {i.demo && variant !== "tab" && <span className="legz-badge legz-badge--warn ml-auto" style={{ minHeight: 22, fontSize: 11 }}>Demo data</span>}
        <Badge item={i} counts={counts} />
      </Link>
    );
  };

  // "Messages" opens the command center, which is Developer-only on the
  // server (docs/ROLES.md) — hide it for Owner instead of a dead end.
  const ownerNav = OWNER_NAV.filter((i) => isSuper || i.key !== "inbox");
  const tabs = ownerNav.filter((i) => i.tab);
  const rest = [...ownerNav.filter((i) => !i.tab), ...(isSuper ? [...TECH_NAV, ...MORE_NAV] : [])];
  const moreActive = rest.some((i) => isNavActive(i.href, path, hash));

  return (
    <>
      <aside className="legz-side" aria-label="Owner tools">
        <Link href="/owner" className="legz-side__brand">
          <img src={logoSrc} alt={BRAND.name} className="h-10 w-auto" width={80} height={40} />
          <span className="legz-badge legz-badge--ok" aria-label={"Signed in as " + (roleLabel((user as any)?.role) ?? "Admin")}>{roleLabel((user as any)?.role) ?? "Admin"}</span>
        </Link>
        <nav aria-label="Owner" className="legz-side__nav">
          {ownerNav.map((i) => item(i, "side"))}
          {isSuper && (<>
            <p className="legz-eyebrow legz-side__group">Tech / Admin</p>
            {TECH_NAV.map((i) => item(i, "side"))}
            <p className="legz-eyebrow legz-side__group">More</p>
            {MORE_NAV.map((i) => item(i, "side"))}
          </>)}
        </nav>
        <div className="legz-side__foot">
          {isSuper && <PaymentsStatus paused={paused} />}
          <div className="flex gap-2">
            <Link href="/" className="legz-btn legz-btn--ghost legz-btn--sm flex-1"><Store className="h-4 w-4" aria-hidden="true" />Store</Link>
            {onSignOut && <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm legz-btn--icon" onClick={onSignOut} aria-label={"Sign out" + (userName ? " " + userName : "")}><LogOut className="h-4 w-4" aria-hidden="true" /></button>}
          </div>
        </div>
      </aside>

      <nav className="legz-tabbar" aria-label="Owner">
        {tabs.map((i) => item(i, "tab"))}
        <button type="button" className={cn("legz-tab", moreActive && "is-active")} onClick={() => setMoreOpen(true)} aria-haspopup="dialog" aria-expanded={moreOpen}>
          <MoreHorizontal className="h-5 w-5" aria-hidden="true" />
          <span className="legz-nav__label">More</span>
        </button>
      </nav>
      <Sheet open={moreOpen} onOpenChange={setMoreOpen}>
        <SheetContent side="bottom" className="legz-scope legz-sheet legz-sheet--bottom">
          <SheetHeader>
            <SheetTitle className="legz-h3">Owner tools</SheetTitle>
            <SheetDescription className="legz-muted">Everything not in the tab bar.</SheetDescription>
          </SheetHeader>
          <nav aria-label="More owner tools" className="legz-side__nav px-4 pb-4">
            {rest.map((i) => item(i, "sheet"))}
            {isSuper && <div className="flex gap-2 pt-3"><PaymentsStatus paused={paused} /></div>}
            <div className="flex gap-2 pt-2">
              <Link href="/" className="legz-btn legz-btn--ghost legz-btn--sm flex-1"><Store className="h-4 w-4" aria-hidden="true" />Store</Link>
              {onSignOut && <button type="button" className="legz-btn legz-btn--ghost legz-btn--sm flex-1" onClick={onSignOut}><LogOut className="h-4 w-4" aria-hidden="true" />Sign out</button>}
            </div>
          </nav>
        </SheetContent>
      </Sheet>
    </>
  );
}

export default AdminSidebar;

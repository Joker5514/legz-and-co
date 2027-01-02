import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import NotFound from "@/pages/NotFound";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import { ThemeProvider } from "./contexts/ThemeContext";
import { lazy, Suspense, useEffect, useRef } from "react";
import { applyPageMeta } from "./lib/pageMeta";
import { shouldHideFloatingPills } from "./lib/shopFacts";
import SignInUnavailableNotice from "./components/SignInUnavailableNotice";

// Eagerly loaded (critical path — landing page only; every other route
// is code-split below so first paint doesn't pay for cart/checkout code)
import Home from "./pages/Home";
const Products = lazy(() => import("./pages/Products"));
const Cart = lazy(() => import("./pages/Cart"));
const Checkout = lazy(() => import("./pages/Checkout"));

// Lazy loaded (non-critical)
const AIAssistant = lazy(() => import("./pages/AIAssistant"));
const ProductCustomizer = lazy(() => import("./pages/ProductCustomizer"));
const DesignGenerator = lazy(() => import("./pages/DesignGenerator"));
const DesignStudio = lazy(() => import("./pages/DesignStudio"));
const VirtualTryOn = lazy(() => import("./pages/VirtualTryOn"));
const CustomShirts = lazy(() => import("./pages/CustomShirts"));
const LoyaltyDashboard = lazy(() => import("./pages/LoyaltyDashboard"));
const ProductDetail = lazy(() => import("./pages/ProductDetail"));
const OrderConfirmation = lazy(() => import("./pages/OrderConfirmation"));
const OrderDetail = lazy(() => import("./pages/OrderDetail"));
const OrderHistory = lazy(() => import("./pages/OrderHistory"));
const Profile = lazy(() => import("./pages/Profile"));
const Wishlist = lazy(() => import("./pages/Wishlist"));
const ReferralPage = lazy(() => import("./pages/ReferralPage"));
const ReferralDashboard = lazy(() => import("./pages/ReferralDashboard"));
const SpinnerWheelPage = lazy(() => import("./pages/SpinnerWheelPage"));
const SupportCenter = lazy(() => import("./pages/SupportCenter"));
const Help = lazy(() => import("./pages/Help"));
const Faq = lazy(() => import("./pages/Faq"));
const Contact = lazy(() => import("./pages/Contact"));
const Policies = lazy(() => import("./pages/Policies"));
const CustomerDashboard = lazy(() => import("./pages/CustomerDashboard"));
const TrackOrder = lazy(() => import("./pages/TrackOrder"));

// Admin pages (lazy — only loaded for admin users)
const AdminDashboard = lazy(() => import("./pages/admin/Dashboard"));
const AdminHub = lazy(() => import("./pages/admin/AdminHub"));
const AdminOrders = lazy(() => import("./pages/admin/Orders"));
const AdminCustomers = lazy(() => import("./pages/admin/Customers"));
const AdminFulfillment = lazy(() => import("./pages/admin/Fulfillment"));
const AdminAuditLogs = lazy(() => import("./pages/admin/AuditLogs"));
const CommandCenter = lazy(() => import("./pages/admin/CommandCenter"));
const KillSwitches = lazy(() => import("./pages/admin/KillSwitches"));
const AdminModules = lazy(() => import("./pages/admin/Modules"));
const BlogList = lazy(() => import("./pages/Blog").then((m) => ({ default: m.BlogList })));
const BlogPostPage = lazy(() => import("./pages/Blog").then((m) => ({ default: m.BlogPostPage })));
const Reviews = lazy(() => import("./pages/Reviews"));
const About = lazy(() => import("./pages/About"));
const Shop = lazy(() => import("./pages/Shop"));
const NewReleases = lazy(() => import("./pages/NewReleases"));
const Sourcing = lazy(() => import("./pages/Sourcing"));
const OwnerHome = lazy(() => import("./pages/admin/OwnerSimple").then((m) => ({ default: m.OwnerHome })));
const OwnerProducts = lazy(() => import("./pages/admin/OwnerSimple").then((m) => ({ default: m.OwnerProducts })));
const OwnerSwitch = lazy(() => import("./pages/admin/OwnerSimple").then((m) => ({ default: m.OwnerSwitch })));
const OwnerMakeSheet = lazy(() => import("./pages/admin/OwnerSimple").then((m) => ({ default: m.OwnerMakeSheet })));
const OwnerAppearance = lazy(() => import("./pages/admin/OwnerAppearance").then((m) => ({ default: m.OwnerAppearance })));
const OwnerSell = lazy(() => import("./pages/admin/OwnerSell").then((m) => ({ default: m.OwnerSell })));
import { AppearanceProvider } from "./components/legz/AppearanceProvider";
// Floating chat pills: lazy so their code stays out of the entry chunk;
// they render as soon as their small chunks arrive.
const ChatWidget = lazy(() => import("./components/ChatWidget"));
const DesignChat = lazy(() => import("./components/DesignChat"));

/** Keeps title/description/canonical/OG/robots in sync with the route,
 * scrolls to top, and moves focus to the page heading/main so keyboard
 * and screen-reader users start at the new page, not the old position. */
function PageMeta() {
  const [location] = useLocation();
  const first = useRef(true);
  useEffect(() => {
    applyPageMeta(document, location, window.location.origin);
    if (first.current) { first.current = false; return; }
    if (window.location.hash) return; // in-page anchor: let the browser land there
    window.scrollTo({ top: 0 });
    const target = document.querySelector<HTMLElement>("main h1, main, #main-content");
    target?.setAttribute("tabindex", "-1");
    target?.focus({ preventScroll: true });
  }, [location]);
  return null;
}

function FloatingPills() {
  const [location] = useLocation();
  if (shouldHideFloatingPills(location)) return null;
  return (
    <Suspense fallback={null}>
      <ChatWidget />
      <DesignChat />
    </Suspense>
  );
}

function Router() {
  return (
    <Suspense fallback={<div className="flex items-center justify-center min-h-screen">Loading…</div>}>
      <Switch>
        {/* Core storefront */}
        <Route path={"/"} component={Home} />
        <Route path={"/shop"} component={Shop} />
        <Route path={"/new-releases"} component={NewReleases} />
        <Route path={"/sourcing"} component={Sourcing} />
        <Route path={"/products"} component={Products} />
        <Route path={"/products/:productId"} component={ProductDetail} />
        <Route path={"/cart"} component={Cart} />
        <Route path={"/checkout"} component={Checkout} />
        <Route path={"/order-confirmation/:id"} component={OrderConfirmation} />
        <Route path={"/order-confirmation"} component={OrderConfirmation} />
        <Route path={"/orders"} component={OrderHistory} />
        <Route path={"/orders/:orderId"} component={OrderDetail} />
        <Route path={"/track"} component={TrackOrder} />

        {/* Account */}
        <Route path={"/profile"} component={Profile} />
        <Route path={"/dashboard"} component={CustomerDashboard} />
        <Route path={"/wishlist"} component={Wishlist} />
        <Route path={"/support"} component={SupportCenter} />
        <Route path={"/help"} component={Help} />
        <Route path={"/faq"} component={Faq} />
        <Route path={"/contact"} component={Contact} />
        <Route path={"/policies"} component={Policies} />
        <Route path={"/reviews"} component={Reviews} />
        <Route path={"/blog/:slug"} component={BlogPostPage} />
        <Route path={"/blog"} component={BlogList} />
        <Route path={"/about"} component={About} />

        {/* Customization & AI */}
        <Route path={"/customize/:productId"} component={ProductCustomizer} />
        <Route path={"/customize"} component={ProductCustomizer} />
        <Route path={"/design-generator"} component={DesignGenerator} />
        <Route path={"/design-studio"} component={DesignStudio} />
        <Route path={"/try-on"} component={VirtualTryOn} />
        <Route path={"/custom-shirts"} component={CustomShirts} />
        <Route path={"/ai-assistant"} component={AIAssistant} />

        {/* Loyalty & Rewards */}
        <Route path={"/loyalty"} component={LoyaltyDashboard} />
        <Route path={"/referral"} component={ReferralPage} />
        <Route path={"/referral/dashboard"} component={ReferralDashboard} />
        <Route path={"/spinner"} component={SpinnerWheelPage} />

        {/* Owner Simple Mode (Heather) */}
        <Route path={"/owner"} component={OwnerHome} />
        <Route path={"/owner/products"} component={OwnerProducts} />
        <Route path={"/owner/sell"} component={OwnerSell} />
        <Route path={"/owner/switch"} component={OwnerSwitch} />
        <Route path={"/owner/appearance"} component={OwnerAppearance} />
        <Route path={"/owner/orders/:orderId"} component={OwnerMakeSheet} />

        {/* Admin */}
        <Route path={"/admin/command-center"} component={CommandCenter} />
        <Route path={"/admin/kill-switches"} component={KillSwitches} />
        <Route path={"/admin/modules"} component={AdminModules} />
        <Route path={"/admin/hub"} component={AdminHub} />
        <Route path={"/admin"} component={AdminHub} />
        <Route path={"/admin/dashboard"} component={AdminDashboard} />
        <Route path={"/admin/orders"} component={AdminOrders} />
        <Route path={"/admin/customers"} component={AdminCustomers} />
        <Route path={"/admin/fulfillment"} component={AdminFulfillment} />
        <Route path={"/admin/audit-logs"} component={AdminAuditLogs} />

        {/* Fallbacks */}
        <Route path={"/404"} component={NotFound} />
        <Route component={NotFound} />
      </Switch>
    </Suspense>
  );
}

// NOTE: About Theme
// - Premium black/gold theme matching the diamond-crown logo (dark in both modes)
// - To enable dark mode toggle, uncomment `switchable` and use `useTheme` hook

function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider
        defaultTheme="dark"
        // switchable
      >
        <TooltipProvider>
          <AppearanceProvider>
          <PageMeta />
          <a
            href="#main-content"
            className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-[var(--gold-400,#d4af37)] focus:px-4 focus:py-2 focus:font-semibold focus:text-black"
          >
            Skip to main content
          </a>
          <Toaster />
          <SignInUnavailableNotice />
          {/* Bottom padding so fixed Design/Chat pills never cover page
              content at the fold or page end (44px pill + offset + safe area). */}
          <div id="main-content" tabIndex={-1} className="pb-[calc(8.75rem+env(safe-area-inset-bottom,0px))] min-[560px]:pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))]">
            <Router />
          </div>
          <FloatingPills />
          </AppearanceProvider>
        </TooltipProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}

export default App;

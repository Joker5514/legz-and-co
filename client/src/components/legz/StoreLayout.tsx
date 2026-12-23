import { CutoffBanner } from "./CutoffBanner";
import { StoreFooter } from "./StoreFooter";
import { StoreHeader } from "./StoreHeader";

export function StoreLayout({ children, cartCount, secure, sticky }: { children: React.ReactNode; cartCount?: number; secure?: boolean; sticky?: boolean }) {
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 legz-btn legz-btn--primary">Skip to content</a>
      <CutoffBanner />
      <StoreHeader cartCount={cartCount} secure={secure} />
      <main id="main" className={"mx-auto max-w-[1280px] px-4 pb-16 pt-8 sm:px-10" + (sticky ? " legz-has-sticky" : "")}>
        {children}
      </main>
      <StoreFooter />
    </div>
  );
}

export default StoreLayout;

import type { ReactNode } from "react";
import { CutoffBanner } from "./CutoffBanner";
import { StoreFooter } from "./StoreFooter";
import { StoreHeader } from "./StoreHeader";

/**
 * Shared storefront shell for legacy pages that previously rendered
 * bare (no header, no footer, no way back into the shop): customizer,
 * design generator, AI assistant, reviews, wishlist, profile.
 * Children keep their own <main> landmark.
 */
export function StoreShell({ children }: { children: ReactNode }) {
  return (
    <div className="legz-scope legz-backdrop min-h-screen">
      <CutoffBanner />
      <StoreHeader />
      {children}
      <StoreFooter />
    </div>
  );
}

export default StoreShell;

import { createContext, useContext, useEffect } from "react";
import { useLocation } from "wouter";
import { trpc } from "@/lib/trpc";
import {
  DEFAULT_APPEARANCE,
  appearanceCssVars,
  fontPairingStylesheetUrl,
  getLogoChoice,
  type AppearanceSettings,
  type SeasonalOverlayId,
} from "@shared/appearance";

/**
 * Applies the owner's saved appearance site-wide: CSS variables on <html>
 * (existing design tokens only), the allow-listed Google Fonts pairing, and
 * the seasonal overlay layer. Falls back to the brand default while loading
 * or if the settings read fails — appearance must never break the store.
 */
export function SeasonalOverlay({
  overlay,
  inline = false,
}: {
  overlay: SeasonalOverlayId;
  /** Inline = clipped to a positioned preview box instead of the viewport. */
  inline?: boolean;
}) {
  if (overlay === "none") return null;
  return (
    <div
      aria-hidden="true"
      data-seasonal-overlay={overlay}
      className={`legz-seasonal legz-seasonal--${overlay}${inline ? " legz-seasonal--inline" : ""}`}
    >
      <div className="legz-seasonal__garland" />
      <div className="legz-seasonal__fall legz-seasonal__fall--a" />
      <div className="legz-seasonal__fall legz-seasonal__fall--b" />
    </div>
  );
}

function applyAppearance(settings: AppearanceSettings) {
  const root = document.documentElement;
  for (const [name, value] of Object.entries(appearanceCssVars(settings))) {
    root.style.setProperty(name, value);
  }
  root.dataset.seasonalOverlay = settings.seasonalOverlay;
  const href = fontPairingStylesheetUrl(settings.fontPairing);
  let link = document.querySelector<HTMLLinkElement>('link[data-legz-appearance-fonts]');
  if (!link) {
    link = document.createElement("link");
    link.rel = "stylesheet";
    link.dataset.legzAppearanceFonts = "";
    document.head.appendChild(link);
  }
  if (link.href !== href) link.href = href;
  // Favicon follows the chosen logo (classic keeps the shipped favicon).
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon) {
    const logo = getLogoChoice(settings.logoId);
    const iconHref = logo.id === "classic" ? "/favicon.png" : logo.src;
    if (!icon.href.endsWith(iconHref)) {
      icon.href = iconHref;
      icon.type = logo.id === "classic" ? "image/png" : "image/webp";
    }
  }
}

const BrandLogoContext = createContext<string>(getLogoChoice("classic").src);

/** Chosen logo src for header/hero/footer; brand default outside provider. */
export function useBrandLogo(): string {
  return useContext(BrandLogoContext);
}

export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const query = trpc.owner.appearance.get.useQuery(undefined, {
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
  const settings = (query.data as AppearanceSettings | undefined) ?? DEFAULT_APPEARANCE;

  useEffect(() => {
    applyAppearance(settings);
  }, [settings]);

  const [path] = useLocation();
  // Seasonal decoration is storefront-only; owner/admin tools stay clean.
  const isAdminRoute = path.startsWith("/owner") || path.startsWith("/admin");
  return (
    <BrandLogoContext.Provider value={getLogoChoice(settings.logoId).src}>
      {children}
      {!isAdminRoute && <SeasonalOverlay overlay={settings.seasonalOverlay} />}
    </BrandLogoContext.Provider>
  );
}

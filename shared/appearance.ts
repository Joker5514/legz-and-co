import { z } from "zod";
import { BRAND } from "./brand";

/**
 * Admin appearance settings (Owner Simple Mode "Store look").
 *
 * Persisted as JSON in systemSettings under `owner_appearance_settings`.
 * Deliberately constrained so an owner/developer can restyle the storefront
 * without being able to break it:
 *  - fonts come from a fixed safe pairing list (no arbitrary font names/URLs)
 *  - colours are hex tokens guarded by WCAG contrast checks
 *  - seasonal themes are a decorative overlay layer only (pointer-events:
 *    none, reduced-motion aware) — they never touch layout or checkout
 * Defaults are exactly the shipped brand look, so "reset" restores it.
 */
export const APPEARANCE_SETTINGS_KEY = "owner_appearance_settings";

export const FONT_PAIRINGS = [
  {
    id: "classic",
    label: "Classic gold (brand default)",
    display: "Playfair Display",
    body: "Inter",
    displayStack: '"Playfair Display", Georgia, serif',
    bodyStack: '"Inter", ui-sans-system, system-ui, sans-serif',
    googleFamilies: ["Playfair+Display:wght@500;700;800", "Inter:wght@400;500;600;700"],
  },
  {
    id: "modern",
    label: "Modern clean",
    display: "Montserrat",
    body: "Inter",
    displayStack: '"Montserrat", ui-sans-system, system-ui, sans-serif',
    bodyStack: '"Inter", ui-sans-system, system-ui, sans-serif',
    googleFamilies: ["Montserrat:wght@600;700;800", "Inter:wght@400;500;600;700"],
  },
  {
    id: "boutique",
    label: "Boutique serif",
    display: "Cormorant Garamond",
    body: "Jost",
    displayStack: '"Cormorant Garamond", Georgia, serif',
    bodyStack: '"Jost", ui-sans-system, system-ui, sans-serif',
    googleFamilies: ["Cormorant+Garamond:wght@500;600;700", "Jost:wght@400;500;600"],
  },
  {
    id: "bold",
    label: "Bold street",
    display: "Archivo Black",
    body: "Archivo",
    displayStack: '"Archivo Black", ui-sans-system, system-ui, sans-serif',
    bodyStack: '"Archivo", ui-sans-system, system-ui, sans-serif',
    googleFamilies: ["Archivo+Black", "Archivo:wght@400;500;600;700"],
  },
  {
    id: "soft",
    label: "Soft rounded",
    display: "Quicksand",
    body: "Nunito Sans",
    displayStack: '"Quicksand", ui-sans-system, system-ui, sans-serif',
    bodyStack: '"Nunito Sans", ui-sans-system, system-ui, sans-serif',
    googleFamilies: ["Quicksand:wght@500;600;700", "Nunito+Sans:wght@400;600;700"],
  },
] as const;

export type FontPairingId = (typeof FONT_PAIRINGS)[number]["id"];
export const fontPairingIds = FONT_PAIRINGS.map((p) => p.id) as [
  FontPairingId,
  ...FontPairingId[],
];
export function getFontPairing(id: FontPairingId) {
  return FONT_PAIRINGS.find((p) => p.id === id) ?? FONT_PAIRINGS[0];
}
/** Google Fonts stylesheet URL built only from the allow-listed pairing. */
export function fontPairingStylesheetUrl(id: FontPairingId): string {
  const p = getFontPairing(id);
  return (
    "https://fonts.googleapis.com/css2?family=" +
    p.googleFamilies.join("&family=") +
    "&display=swap"
  );
}

export const SEASONAL_OVERLAYS = [
  { id: "none", label: "No seasonal overlay" },
  { id: "christmas", label: "Christmas (snow + garland)" },
  { id: "valentines", label: "Valentine's (rose petals)" },
  { id: "halloween", label: "Halloween (ember dots)" },
  { id: "spring", label: "Spring (pastel blossom)" },
] as const;
export type SeasonalOverlayId = (typeof SEASONAL_OVERLAYS)[number]["id"];
export const seasonalOverlayIds = SEASONAL_OVERLAYS.map((o) => o.id) as [
  SeasonalOverlayId,
  ...SeasonalOverlayId[],
];

/** Logo choices for Store look. Default is the shipped embellished logo. */
export const LOGO_CHOICES = [
  { id: "classic", label: "Classic crown (brand default)", src: BRAND.logoDark },
  { id: "gold-heels", label: "Gold LEGZ & heels", src: "/legz-logo-gold-heels.webp" },
  { id: "gold-eye", label: "Gold eye & crown", src: "/legz-logo-gold-eye.webp" },
  { id: "gold-outline", label: "Gold LEGZ outline", src: "/legz-logo-gold-outline.webp" },
] as const;
export type LogoChoiceId = (typeof LOGO_CHOICES)[number]["id"];
export const logoChoiceIds = LOGO_CHOICES.map((l) => l.id) as [
  LogoChoiceId,
  ...LogoChoiceId[],
];
export function getLogoChoice(id: LogoChoiceId | undefined) {
  return LOGO_CHOICES.find((l) => l.id === id) ?? LOGO_CHOICES[0];
}

const hexColor = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour like #d4af37")
  .transform((v) => v.toLowerCase());

export const appearanceSettingsSchema = z
  .object({
    version: z.literal(1),
    fontPairing: z.enum(fontPairingIds),
    colors: z
      .object({
        /** Buttons, links, highlights (brand gold by default). */
        accent: hexColor,
        /** Page background. */
        background: hexColor,
        /** Card / panel surface. */
        surface: hexColor,
        /** Main text colour. */
        text: hexColor,
      })
      .strict(),
    seasonalOverlay: z.enum(seasonalOverlayIds),
    // Default keeps settings saved before logo choices parsing unchanged.
    logoId: z.enum(logoChoiceIds).default("classic"),
  })
  .strict()
  .superRefine((value, ctx) => {
    for (const problem of appearanceContrastProblems(value)) {
      ctx.addIssue({ code: "custom", message: problem });
    }
  });

export type AppearanceSettings = z.infer<typeof appearanceSettingsSchema>;

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  version: 1,
  fontPairing: "classic",
  colors: {
    accent: BRAND.colors.gold,
    background: BRAND.colors.black,
    surface: BRAND.colors.charcoal,
    text: BRAND.colors.offWhite,
  },
  seasonalOverlay: "none",
  logoId: "classic",
};

/* ---------------- WCAG contrast guard ---------------- */

function channelLuminance(c: number): number {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}
export function relativeLuminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return (
    0.2126 * channelLuminance((n >> 16) & 255) +
    0.7152 * channelLuminance((n >> 8) & 255) +
    0.0722 * channelLuminance(n & 255)
  );
}
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
/** Text colour that reads best on top of the accent (button labels). */
export function onAccentColor(accent: string): string {
  return contrastRatio(accent, "#0a0908") >= contrastRatio(accent, "#ffffff")
    ? "#0a0908"
    : "#ffffff";
}

/**
 * Plain-English contrast problems. Empty = safe to save. Body text must hit
 * WCAG AA (4.5:1) on background and surface; the accent (large/bold UI) must
 * hit 3:1 on the background and carry a readable button label.
 */
export function appearanceContrastProblems(
  value: Pick<AppearanceSettings, "colors">,
): string[] {
  const { accent, background, surface, text } = value.colors;
  const problems: string[] = [];
  if (contrastRatio(text, background) < 4.5) {
    problems.push(
      `Text colour is too hard to read on the background (${contrastRatio(text, background).toFixed(1)}:1, needs at least 4.5:1). Pick a lighter text or darker background (or the reverse).`,
    );
  }
  if (contrastRatio(text, surface) < 4.5) {
    problems.push(
      `Text colour is too hard to read on cards (${contrastRatio(text, surface).toFixed(1)}:1, needs at least 4.5:1).`,
    );
  }
  if (contrastRatio(accent, background) < 3) {
    problems.push(
      `Accent colour blends into the background (${contrastRatio(accent, background).toFixed(1)}:1, needs at least 3:1) — buttons and links would disappear.`,
    );
  }
  if (contrastRatio(onAccentColor(accent), accent) < 4.5) {
    problems.push("Button text would be unreadable on that accent colour. Pick a darker or lighter accent.");
  }
  return problems;
}

/** Parse persisted JSON; anything invalid falls back to the brand default. */
export function parseAppearanceSettings(value: unknown): AppearanceSettings {
  const parsed = appearanceSettingsSchema.safeParse(value);
  return parsed.success ? parsed.data : DEFAULT_APPEARANCE;
}

/**
 * CSS custom properties applied to <html>. Only existing design tokens are
 * overridden, so every page/component that already uses the tokens restyles
 * together and nothing structural changes.
 */
export function appearanceCssVars(
  settings: AppearanceSettings,
): Record<string, string> {
  const pairing = getFontPairing(settings.fontPairing);
  const { accent, background, surface, text } = settings.colors;
  const onAccent = onAccentColor(accent);
  return {
    "--font-sans": pairing.bodyStack,
    "--font-display": pairing.displayStack,
    "--background": background,
    "--foreground": text,
    "--card": surface,
    "--card-foreground": text,
    "--popover": surface,
    "--popover-foreground": text,
    "--primary": accent,
    "--primary-foreground": onAccent,
    "--on-accent": onAccent,
    "--gold": accent,
    "--gold-bright": accent,
    "--gold-300": accent,
    "--gold-400": accent,
    "--gold-500": accent,
    "--ring": accent,
    "--sidebar-primary": accent,
    "--sidebar-primary-foreground": onAccent,
    "--ink-950": background,
    "--ink-900": surface,
    "--ink-800": surface,
    "--text-100": text,
  };
}

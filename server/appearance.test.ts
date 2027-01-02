import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPEARANCE,
  appearanceContrastProblems,
  appearanceCssVars,
  appearanceSettingsSchema,
  contrastRatio,
  LOGO_CHOICES,
  fontPairingStylesheetUrl,
  getLogoChoice,
  parseAppearanceSettings,
} from "../shared/appearance";

describe("appearance settings", () => {
  it("brand default passes its own contrast guard", () => {
    expect(appearanceContrastProblems(DEFAULT_APPEARANCE)).toEqual([]);
    expect(appearanceSettingsSchema.parse(DEFAULT_APPEARANCE)).toEqual(DEFAULT_APPEARANCE);
  });

  it("accepts a christmas overlay + safe font pairing", () => {
    const parsed = appearanceSettingsSchema.parse({
      ...DEFAULT_APPEARANCE,
      fontPairing: "boutique",
      seasonalOverlay: "christmas",
    });
    expect(parsed.seasonalOverlay).toBe("christmas");
  });

  it("rejects unreadable text/background combinations", () => {
    const bad = {
      ...DEFAULT_APPEARANCE,
      colors: { ...DEFAULT_APPEARANCE.colors, text: "#171512" },
    };
    expect(appearanceContrastProblems(bad).join(" ")).toMatch(/too hard to read/);
    expect(appearanceSettingsSchema.safeParse(bad).success).toBe(false);
  });

  it("rejects accent that blends into the background", () => {
    const bad = {
      ...DEFAULT_APPEARANCE,
      colors: { ...DEFAULT_APPEARANCE.colors, accent: "#14120f" },
    };
    expect(appearanceContrastProblems(bad).join(" ")).toMatch(/blends into the background/);
  });

  it("rejects arbitrary fonts, overlays, and non-hex colours", () => {
    expect(
      appearanceSettingsSchema.safeParse({ ...DEFAULT_APPEARANCE, fontPairing: "Comic Sans" })
        .success,
    ).toBe(false);
    expect(
      appearanceSettingsSchema.safeParse({ ...DEFAULT_APPEARANCE, seasonalOverlay: "snow-globe" })
        .success,
    ).toBe(false);
    expect(
      appearanceSettingsSchema.safeParse({
        ...DEFAULT_APPEARANCE,
        colors: { ...DEFAULT_APPEARANCE.colors, accent: "gold" },
      }).success,
    ).toBe(false);
    expect(
      appearanceSettingsSchema.safeParse({
        ...DEFAULT_APPEARANCE,
        colors: { ...DEFAULT_APPEARANCE.colors, accent: "red; } body { display:none" },
      }).success,
    ).toBe(false);
  });

  it("corrupt persisted settings fall back to brand default", () => {
    expect(parseAppearanceSettings(null)).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearanceSettings({ version: 99 })).toEqual(DEFAULT_APPEARANCE);
    expect(parseAppearanceSettings("nope")).toEqual(DEFAULT_APPEARANCE);
  });

  it("contrast ratio is symmetric and sane", () => {
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 0);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0);
    expect(contrastRatio("#d4af37", "#d4af37")).toBeCloseTo(1, 5);
  });

  it("css vars only override existing design tokens", () => {
    const vars = appearanceCssVars({ ...DEFAULT_APPEARANCE, fontPairing: "modern" });
    expect(vars["--font-display"]).toContain("Montserrat");
    expect(vars["--background"]).toBe(DEFAULT_APPEARANCE.colors.background);
    expect(vars["--primary"]).toBe(DEFAULT_APPEARANCE.colors.accent);
    expect(vars["--on-accent"]).toBe("#0a0908");
    for (const name of Object.keys(vars)) expect(name.startsWith("--")).toBe(true);
  });

  it("logo choices: 3 new + classic default, old saved settings still parse", () => {
    expect(LOGO_CHOICES.map((l) => l.id)).toEqual([
      "classic",
      "gold-heels",
      "gold-eye",
      "gold-outline",
    ]);
    expect(DEFAULT_APPEARANCE.logoId).toBe("classic");
    expect(getLogoChoice("gold-eye").src).toBe("/legz-logo-gold-eye.webp");
    expect(getLogoChoice(undefined).id).toBe("classic");
    const { logoId: _omit, ...preLogoSettings } = DEFAULT_APPEARANCE;
    expect(parseAppearanceSettings(preLogoSettings).logoId).toBe("classic");
    expect(
      appearanceSettingsSchema.parse({ ...DEFAULT_APPEARANCE, logoId: "gold-heels" }).logoId,
    ).toBe("gold-heels");
    expect(
      appearanceSettingsSchema.safeParse({ ...DEFAULT_APPEARANCE, logoId: "https://evil.example/x.png" })
        .success,
    ).toBe(false);
  });

  it("font stylesheet URL comes only from the allow-list", () => {
    expect(fontPairingStylesheetUrl("classic")).toContain("fonts.googleapis.com");
    expect(fontPairingStylesheetUrl("classic")).toContain("Playfair+Display");
  });
});

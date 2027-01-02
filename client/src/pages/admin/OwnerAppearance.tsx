import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { trpc } from "@/lib/trpc";
import { OwnerShell } from "@/components/legz/OwnerShell";
import { SeasonalOverlay } from "@/components/legz/AppearanceProvider";
import { BrandName } from "@/components/legz/BrandName";
import { ErrorState } from "@/components/legz/ErrorState";
import {
  DEFAULT_APPEARANCE,
  FONT_PAIRINGS,
  LOGO_CHOICES,
  SEASONAL_OVERLAYS,
  getLogoChoice,
  appearanceContrastProblems,
  appearanceCssVars,
  getFontPairing,
  type AppearanceSettings,
} from "@shared/appearance";

/**
 * Owner "Store look": fonts, colours, seasonal overlay. Plain English, live
 * preview, contrast guard blocks unreadable combinations before save, and
 * Reset restores the brand default. Owner (management_admin) and developer
 * (super_admin) both reach this through OwnerShell + adminProcedure.
 */
const COLOR_FIELDS = [
  { key: "accent", label: "Accent (buttons & links)" },
  { key: "background", label: "Page background" },
  { key: "surface", label: "Card background" },
  { key: "text", label: "Text" },
] as const;

export function OwnerAppearance() {
  return (
    <OwnerShell>
      <OwnerAppearanceBody />
    </OwnerShell>
  );
}

function OwnerAppearanceBody() {
  const utils = trpc.useUtils();
  const query = trpc.owner.appearance.get.useQuery(undefined, { retry: false });
  const update = trpc.owner.appearance.update.useMutation();
  const reset = trpc.owner.appearance.reset.useMutation();
  const [draft, setDraft] = useState<AppearanceSettings>(DEFAULT_APPEARANCE);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (query.data && !dirty) setDraft(query.data as AppearanceSettings);
  }, [query.data, dirty]);

  const problems = useMemo(() => appearanceContrastProblems(draft), [draft]);
  const busy = update.isPending || reset.isPending;
  const pairing = getFontPairing(draft.fontPairing);

  const edit = (next: AppearanceSettings) => {
    setDraft(next);
    setDirty(true);
  };

  const save = async () => {
    if (problems.length) {
      toast.error(problems[0]);
      return;
    }
    try {
      const saved = await update.mutateAsync(draft);
      setDraft(saved as AppearanceSettings);
      setDirty(false);
      await utils.owner.appearance.get.invalidate();
      toast.success("Store look saved. Customers see it right away.");
    } catch (e: any) {
      toast.error(e?.message ? String(e.message) : "That didn't save. Nothing was changed.");
    }
  };

  const resetToBrand = async () => {
    if (!window.confirm("Reset to the brand look? Your fonts, colours and overlay choices will be replaced.")) return;
    try {
      const saved = await reset.mutateAsync();
      setDraft(saved as AppearanceSettings);
      setDirty(false);
      await utils.owner.appearance.get.invalidate();
      toast.success("Back to the brand look (black & gold, no overlay).");
    } catch (e: any) {
      toast.error(e?.message ? String(e.message) : "Reset didn't work. Nothing was changed.");
    }
  };

  return (
    <div className="legz-page">
      <header>
        <p className="legz-eyebrow">Your store</p>
        <h1 className="legz-h1 legz-gradient-text mt-2">Store look</h1>
        <p className="legz-muted mt-2">
          Pick a logo, change fonts, colours, or add a seasonal overlay. The overlay is
          decoration only — it never covers buttons or checkout. Prices live
          under Products &amp; prices.
        </p>
      </header>

      {query.isLoading ? (
        <div className="legz-skel h-40" aria-busy="true" aria-label="Loading store look" />
      ) : query.isError ? (
        // Never edit/save over a look we couldn't load — that would silently
        // overwrite the saved settings with defaults.
        <div className="legz-card">
          <ErrorState
            title="Couldn't load your store look"
            body="Your saved look is unchanged. Try again before editing."
            onRetry={() => void query.refetch()}
            retrying={query.isFetching}
          />
        </div>
      ) : (
        <>
          <section className="legz-card" aria-labelledby="look-logo">
            <h2 id="look-logo" className="legz-h3">Logo</h2>
            <p className="legz-muted text-sm mt-2">
              Shows in the header, home hero, footer and browser tab icon.
            </p>
            <div className="grid gap-3 mt-4 sm:grid-cols-2" role="radiogroup" aria-label="Logo choice">
              {LOGO_CHOICES.map((logo) => (
                <button
                  key={logo.id}
                  type="button"
                  role="radio"
                  aria-checked={draft.logoId === logo.id}
                  className={`legz-option text-left ${draft.logoId === logo.id ? "legz-option--selected" : ""}`}
                  style={{ minHeight: 56 }}
                  onClick={() => edit({ ...draft, logoId: logo.id })}
                >
                  <span className="flex items-center gap-3">
                    <img src={logo.src} alt="" className="h-14 w-14 shrink-0 rounded-lg object-contain" style={{ background: "#0a0908" }} />
                    <span>{logo.label}</span>
                  </span>
                  {draft.logoId === logo.id && <span className="legz-badge legz-badge--gold">Chosen</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="legz-card" aria-labelledby="look-fonts">
            <h2 id="look-fonts" className="legz-h3">Fonts</h2>
            <div className="grid gap-3 mt-4" role="radiogroup" aria-label="Font pairing">
              {FONT_PAIRINGS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={draft.fontPairing === p.id}
                  className={`legz-option text-left ${draft.fontPairing === p.id ? "legz-option--selected" : ""}`}
                  style={{ minHeight: 56 }}
                  onClick={() => edit({ ...draft, fontPairing: p.id })}
                >
                  <span>
                    <span className="block text-lg" style={{ fontFamily: p.displayStack }}>
                      Wear Your Identity
                    </span>
                    <span className="block text-sm legz-muted" style={{ fontFamily: p.bodyStack }}>
                      {p.label} · {p.display} + {p.body}
                    </span>
                  </span>
                  {draft.fontPairing === p.id && <span className="legz-badge legz-badge--gold">Chosen</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="legz-card" aria-labelledby="look-colors">
            <h2 id="look-colors" className="legz-h3">Colours</h2>
            <p className="legz-muted text-sm mt-2">
              We check readability for you — combinations customers couldn't
              read won't save.
            </p>
            <div className="grid gap-4 mt-4 sm:grid-cols-2">
              {COLOR_FIELDS.map(({ key, label }) => (
                <div key={key} className="legz-input">
                  <label htmlFor={`look-${key}`}>{label}</label>
                  <div className="flex items-center gap-3">
                    <input
                      id={`look-${key}`}
                      type="color"
                      value={draft.colors[key]}
                      aria-label={label}
                      style={{ width: 56, height: 48, padding: 2, background: "transparent", border: "1px solid var(--line-500)", borderRadius: 10 }}
                      onChange={(e) =>
                        edit({ ...draft, colors: { ...draft.colors, [key]: e.target.value } })
                      }
                    />
                    <span className="legz-num">{draft.colors[key]}</span>
                  </div>
                </div>
              ))}
            </div>
            {problems.length > 0 && (
              <div role="alert" className="mt-4 space-y-1">
                {problems.map((p) => (
                  <p key={p} className="text-sm" style={{ color: "var(--danger)" }}>{p}</p>
                ))}
              </div>
            )}
          </section>

          <section className="legz-card" aria-labelledby="look-overlay">
            <h2 id="look-overlay" className="legz-h3">Seasonal overlay</h2>
            <div className="grid gap-3 mt-4" role="radiogroup" aria-label="Seasonal overlay">
              {SEASONAL_OVERLAYS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={draft.seasonalOverlay === o.id}
                  className={`legz-option text-left ${draft.seasonalOverlay === o.id ? "legz-option--selected" : ""}`}
                  style={{ minHeight: 52 }}
                  onClick={() => edit({ ...draft, seasonalOverlay: o.id })}
                >
                  <span>{o.label}</span>
                  {draft.seasonalOverlay === o.id && <span className="legz-badge legz-badge--gold">On</span>}
                </button>
              ))}
            </div>
          </section>

          <section className="legz-card" aria-labelledby="look-preview">
            <h2 id="look-preview" className="legz-h3">Preview</h2>
            <div
              className="relative overflow-hidden mt-4"
              style={{
                ...(appearanceCssVars(draft) as React.CSSProperties),
                background: draft.colors.background,
                color: draft.colors.text,
                borderRadius: 14,
                border: "1px solid var(--line-700)",
                padding: 20,
                minHeight: 190,
              }}
            >
              <div className="absolute inset-0 overflow-hidden" aria-hidden="true">
                <SeasonalOverlay overlay={draft.seasonalOverlay} inline />
              </div>
              <img src={getLogoChoice(draft.logoId).src} alt="" className="h-20 w-auto" />
              <p style={{ fontFamily: pairing.bodyStack, letterSpacing: ".25em", fontSize: 11, textTransform: "uppercase", color: draft.colors.accent }}>
                <BrandName variant="and" />
              </p>
              <p className="mt-2" style={{ fontFamily: pairing.displayStack, fontSize: 30, fontWeight: 700, lineHeight: 1.1 }}>
                Wear Your Identity
              </p>
              <p className="mt-2 text-sm" style={{ fontFamily: pairing.bodyStack }}>
                Custom apparel, made to order.
              </p>
              <div
                className="mt-4 inline-flex items-center"
                style={{
                  background: draft.colors.surface,
                  borderRadius: 12,
                  padding: "12px 16px",
                  gap: 16,
                }}
              >
                <span style={{ fontFamily: pairing.bodyStack }}>Classic tee</span>
                <strong>$24.99</strong>
                <span
                  className="legz-btn legz-btn--primary legz-btn--sm"
                  aria-hidden="true"
                >
                  Add to cart
                </span>
              </div>
            </div>
            <p className="legz-muted text-sm mt-3">
              {dirty ? "Unsaved changes — preview only until you save." : "This matches what customers see now."}
            </p>
          </section>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              className="legz-btn legz-btn--primary legz-btn--lg"
              disabled={busy || problems.length > 0 || !dirty}
              aria-busy={busy || undefined}
              onClick={() => void save()}
            >
              {update.isPending ? "Saving…" : "Save store look"}
            </button>
            <button
              type="button"
              className="legz-btn legz-btn--secondary legz-btn--lg"
              disabled={busy}
              onClick={() => void resetToBrand()}
            >
              Reset to brand look
            </button>
          </div>
        </>
      )}
    </div>
  );
}

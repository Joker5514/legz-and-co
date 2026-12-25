# Store look (admin appearance)

Owner Simple Mode → **Store look** (`/owner/appearance`), also in the owner
nav / More sheet. Both logins can edit: owner (`management_admin`, Heather)
and developer (`super_admin`, Randy) — writes go through `adminProcedure`
and are audit-logged (`OWNER_APPEARANCE_UPDATE` / `OWNER_APPEARANCE_RESET`).
If Lane C renames roles, only the procedure gate needs updating.

## What can change
- **Fonts** — fixed safe pairings only (Classic gold / Modern clean /
  Boutique serif / Bold street / Soft rounded). No arbitrary font names or
  URLs; the Google Fonts stylesheet is built from the allow-list.
- **Colours** — accent, page background, card background, text (hex).
  WCAG contrast guard: text ≥ 4.5:1 on background and cards, accent ≥ 3:1
  on background, readable button label. Unreadable combinations cannot save
  (checked in the UI and again server-side via the shared zod schema).
- **Seasonal overlay** — none / Christmas / Valentine's / Halloween /
  Spring. Decorative layer only: `position:fixed; pointer-events:none`,
  storefront routes only (never owner/admin), animation disabled under
  `prefers-reduced-motion`, hidden in forced-colors mode. It cannot block
  taps, shift layout, or touch checkout.
- **Reset to brand look** — restores black/gold, Playfair + Inter, no overlay.

Prices are edited under **Products & prices** (`/owner/products`, existing
owner product/variant price editing); store fees/tax under Switch/settings.

## How it works
Settings persist as JSON in `systemSettings.owner_appearance_settings`
(no migration). `owner.appearance.get` is public so the storefront can
style itself; missing DB or corrupt JSON serves the brand default, never an
error page. The client applies existing design tokens as CSS variables on
`<html>` (`shared/appearance.ts: appearanceCssVars`), so every page that
already uses the tokens restyles together.

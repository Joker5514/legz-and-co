# Legz & Co app — PWA + native (Capacitor) + in-person payments

One app, two sides: customers shop; the owner (Heather) signs in and gets
Owner tools including **Sell in person** (`/owner/sell`). Server role checks
enforce the split — hiding UI is only a courtesy.

## What exists today

| Piece | State |
|---|---|
| Installable PWA (manifest, 192/512 + maskable icons, apple-touch, shortcuts Shop/Owner/Sell) | ✅ built |
| Service worker (`client/public/sw.js`) | ✅ network-first pages, static SWR, **never caches `/api/*`** |
| Install prompt (`InstallAppButton`, footer + sell screen; iOS manual steps) | ✅ built |
| Capacitor config + generated `android/` + `ios/` projects (appId `com.legzandco.app`) | ✅ generated in-repo |
| `VITE_API_BASE_URL` for native (tRPC, login, asset URLs) | ✅ built |
| Owner POS `/owner/sell` (catalog + custom amount, server re-priced) | ✅ built |
| Cash recorded | ✅ works in demo too (owner's own record) |
| Payment link + QR (customer pays on their phone) | ✅ server + UI; needs live Square config |
| Square Terminal (server-driven checkout, pairing code, webhook + poll) | ✅ server + UI; needs a paired Terminal |
| Tap to Pay on the phone | ⚠️ bridge + server verification built; **native SDK plugin is a scaffold** (`native/square-tap-to-pay/`) |
| Push notifications | ⚠️ permission/registration seam only (`client/src/lib/notifications.ts`); nothing sends |

## Honest limits (read before promising anything)

- **Demo mode / payments paused = no charge.** Card methods record the sale
  unpaid and say so. Only a verified Square signal (webhook, Terminal
  read-back, Payments API check) with an exact amount match marks a sale paid.
- **Tap to Pay is native-SDK only.** iPhone XS+/iOS 16.7+ with Apple's Tap
  to Pay entitlement on the developer **organization** account + seller
  Apple ID linking; or Android 9+ NFC phone with developer options off.
  Square's Reader SDK was retired 2025-12-31; there is no official
  Capacitor plugin. Sandbox cannot take a real tap (mock reader only).
- **Square Terminal is $299 hardware**, paired by device code
  (Developer-only: `pos.devices.createPairingCode`), then
  `SQUARE_TERMINAL_DEVICE_ID` is set in the server env.
- **Fees:** Square in-person is 2.6% + 15¢ per tap/insert (verify current
  Square pricing for Heather's account).
- No store submission, signing, or publishing has been done.

## Build the native app

```bash
# 1. Point the bundle at the real server (required — native has no origin)
VITE_API_BASE_URL=https://<production-host> \
VITE_OAUTH_PORTAL_URL=... VITE_APP_ID=... \
  pnpm cap:sync

# 2. Open the native IDE
pnpm cap:android   # Android Studio
pnpm cap:ios       # Xcode (macOS only)
```

Notes:

- Auth cookies: the API host must set cookies the WebView accepts
  (SameSite=None; Secure for cross-site native origin) — verify on device
  before release; same-origin PWA is unaffected.
- `pnpm app:check` validates manifest/icons/SW/Capacitor invariants (CI).
- Icons: generated from `client/public/legz-co-logo-dark.webp` into
  `client/public/icons/`; native launcher icons still need the usual
  `@capacitor/assets` pass before store submission.

## Tap to Pay authorization (TODO, needs Randy/Heather)

The Mobile Payments SDK is authorized per-seller. The flow to build:

1. Heather connects Square via the existing OAuth connect flow; server
   stores her tokens encrypted (already the pattern in `squareConnections`).
2. Server mints/refreshes a **short-lived** seller access token and hands
   it to the signed-in owner app over the authenticated API for SDK
   authorization only. `pos.tapToPayConfig` currently returns **status
   only** — deliberately no token — until this flow is reviewed.
3. Native plugin (`native/square-tap-to-pay/`) authorizes the SDK, collects
   the server-priced amount, returns Square's payment id.
4. Server `pos.confirmTapPayment` verifies status/amount/location via the
   Payments API before marking paid (already built + tested).

Never embed `SQUARE_ACCESS_TOKEN` (or any long-lived secret) in the app
binary, the PWA, or this repo.

## Push (TODO)

Add `@capacitor/push-notifications`, APNs key + FCM config, a server table
for device tokens, and a sender. `registerPush()` in
`client/src/lib/notifications.ts` is the single seam that starts returning
a real token; until then it returns `null` with a reason and nothing sends.

## Server env for in-person payments

Existing Square env (see `docs/ENV_MATRIX.md`) plus:

- `SQUARE_TERMINAL_DEVICE_ID` — paired Terminal device id (from
  `pos.devices.list` after pairing). Unset = Terminal method shows
  "No Square Terminal is paired yet."
- Webhook must subscribe to `terminal.checkout.updated` in addition to the
  existing payment/refund events, same URL + signature key.

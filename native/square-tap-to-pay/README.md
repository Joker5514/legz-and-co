# LegzTapToPay native plugin — scaffold (not yet compiled)

Tap to Pay on the phone is **Square Mobile Payments SDK only**. There is no
official Capacitor plugin (Square's Reader SDK was retired 2025-12-31), so
Legz ships its own thin Capacitor plugin named **`LegzTapToPay`** wrapping
the Mobile Payments SDK on each platform. The web side is already built:
`client/src/lib/payments/nativeTapToPay.ts` detects this plugin, and
`server/pos.ts` verifies every claimed payment with Square before marking a
sale paid. Until this native plugin is compiled into the app, Tap to Pay
honestly reports unavailable and Terminal / payment-link / cash carry
in-person sales.

## Plugin contract (what the JS bridge calls)

```ts
isAvailable(): Promise<{ available: boolean; reason?: string; platform?: string }>
authorize(opts: { authorizationCode?: string }): Promise<{ authorized: boolean; reason?: string }>
collectPayment(opts: {
  amountCents: number; currency: "USD"; referenceId: string; note?: string;
}): Promise<{ paymentId: string; status: string }>
```

Rules that must hold in the native code:

- **Never embed the Square access token in the app.** Authorization uses a
  short-lived seller OAuth token minted by our server for Heather's Square
  account (TODO in `docs/APP.md` — needs her OAuth grant). The server
  endpoint `pos.tapToPayConfig` returns status only, by design.
- `collectPayment` charges exactly `amountCents` (server-priced) with
  `referenceId` = our order id, autocomplete on, and resolves only with
  Square's payment id. Cancellation rejects with a message containing
  "cancel" so the UI can say "no charge was made".
- Sandbox builds use Square's mock reader; sandbox cannot take a real tap.

## iOS (Tap to Pay on iPhone)

Requirements: iPhone XS or newer, iOS 16.7+, a paid Apple Developer
account for the **organization** (account holder requests the Tap to Pay
entitlement from Apple), and the seller linking their Apple ID in-app.

1. Add the Mobile Payments SDK (Swift Package / CocoaPods) to `ios/App`.
2. Add the entitlement `com.apple.developer.proximity-reader.payment.acceptance`
   (see `ios/LegzTapToPay.entitlements.example`) — only after Apple grants it;
   adding it before approval breaks signing.
3. Implement `ios/LegzTapToPayPlugin.swift` (stub here) as a Capacitor
   plugin: check `PaymentCardReader` / Tap to Pay availability, run the
   SDK authorization with the server-minted token, present the tap sheet.
4. Info.plist: location + Bluetooth usage strings the SDK requires.

## Android (Tap to Pay on Android)

Requirements: Android 9+ phone with NFC, developer options **off**,
Google Play services, location permission granted to the app.

1. Add the Mobile Payments SDK AAR/Maven dependency to `android/app`.
2. `AndroidManifest.xml` already declares NFC (optional feature).
3. Implement `android/LegzTapToPayPlugin.kt` (stub here): SDK
   `MobilePaymentsSdk.initialize(...)`, authorization, reader settings,
   `startPaymentActivity` equivalent, map result → payment id.

## Why stubs, not compiled code

Compiling either SDK needs the Square application id + seller OAuth +
Apple entitlement, none of which exist yet, and this repo must never carry
Square secrets. The stubs pin the integration points so the remaining work
is mechanical once Randy/Heather provide: Apple Developer org account,
Square production app + OAuth grant, and a supported phone to test on.

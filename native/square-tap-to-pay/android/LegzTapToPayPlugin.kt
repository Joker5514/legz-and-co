// LegzTapToPay — Android stub. NOT compiled into the app yet.
// See ../README.md. Integration points for Square Mobile Payments SDK
// (Tap to Pay on Android: Android 9+, NFC, developer options OFF).
//
// package com.legzandco.app
//
// import com.getcapacitor.Plugin
// import com.getcapacitor.PluginCall
// import com.getcapacitor.PluginMethod
// import com.getcapacitor.annotation.CapacitorPlugin
// // import com.squareup.sdk.mobilepayments.MobilePaymentsSdk
//
// @CapacitorPlugin(name = "LegzTapToPay")
// class LegzTapToPayPlugin : Plugin() {
//
//   @PluginMethod
//   fun isAvailable(call: PluginCall) {
//     // TODO: SDK capability check (NFC present, OS version, dev options).
//     // Resolve { available, reason } — never guess true.
//   }
//
//   @PluginMethod
//   fun authorize(call: PluginCall) {
//     // TODO: MobilePaymentsSdk.authorizationManager().authorize(
//     //   serverMintedSellerOAuthToken, locationId)
//     // NEVER embed a Square access token in the app.
//   }
//
//   @PluginMethod
//   fun collectPayment(call: PluginCall) {
//     // TODO: PaymentParameters.Builder(amountMoney USD cents)
//     //   .referenceId(referenceId).autocomplete(true).build(),
//     // start the SDK payment activity, resolve { paymentId, status }
//     // or reject with a message containing "cancelled".
//   }
// }

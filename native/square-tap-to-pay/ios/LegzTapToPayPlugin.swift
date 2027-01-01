// LegzTapToPay — iOS stub. NOT compiled into the app yet.
// See ../README.md. Integration points for Square Mobile Payments SDK
// (Tap to Pay on iPhone: iPhone XS+, iOS 16.7+, Apple entitlement required).
//
// import Capacitor
// import SquareMobilePaymentsSDK
//
// @objc(LegzTapToPayPlugin)
// public class LegzTapToPayPlugin: CAPPlugin, CAPBridgedPlugin {
//   public let identifier = "LegzTapToPayPlugin"
//   public let jsName = "LegzTapToPay"
//   public let pluginMethods: [CAPPluginMethod] = [
//     CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
//     CAPPluginMethod(name: "authorize", returnType: CAPPluginReturnPromise),
//     CAPPluginMethod(name: "collectPayment", returnType: CAPPluginReturnPromise),
//   ]
//
//   @objc func isAvailable(_ call: CAPPluginCall) {
//     // TODO: SDK reader capability check (device + iOS version + entitlement).
//     // Resolve { available, reason } — never guess true.
//   }
//
//   @objc func authorize(_ call: CAPPluginCall) {
//     // TODO: authorize SDK with the short-lived seller OAuth token minted
//     // by our server (docs/APP.md). NEVER embed a Square access token here.
//   }
//
//   @objc func collectPayment(_ call: CAPPluginCall) {
//     // TODO: build PaymentParameters(amountMoney: amountCents USD,
//     // referenceID: referenceId, autocomplete: true), present the Tap to
//     // Pay sheet, resolve { paymentId, status } or reject "cancelled".
//   }
// }

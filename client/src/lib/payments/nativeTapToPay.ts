import type { CollectOutcome, PaymentCollector, PosSaleRef } from "./types";

/**
 * Tap to Pay bridge to the native Square Mobile Payments SDK plugin.
 *
 * Reality (researched Jan 2027): tap-to-pay on the phone itself is native
 * SDK only — iPhone XS+/iOS 16.7+ with Apple's Tap to Pay entitlement on
 * the developer account + seller Apple ID linking, or Android 9+ NFC phone
 * with developer options off. Square's Reader SDK was retired 2025-12-31;
 * there is no official Capacitor plugin. So this bridge talks to OUR native
 * plugin (scaffold in native/square-tap-to-pay/, registered as
 * "LegzTapToPay") when the native app provides it, and reports honestly
 * unavailable on web/PWA instead of pretending.
 *
 * The Square access token NEVER lives in the app. The native plugin is
 * authorized with a short-lived seller OAuth token minted server-side
 * (see docs/APP.md "Tap to Pay authorization"); this bridge only passes
 * the server-priced amount + order reference and returns Square's
 * payment id, which the server then verifies via the Payments API
 * before marking the order paid.
 */
export interface LegzTapToPayPlugin {
  isAvailable(): Promise<{ available: boolean; reason?: string; platform?: string }>;
  authorize(opts: { authorizationCode?: string }): Promise<{ authorized: boolean; reason?: string }>;
  collectPayment(opts: {
    amountCents: number;
    currency: "USD";
    referenceId: string;
    note?: string;
  }): Promise<{ paymentId: string; status: string }>;
}

export function getNativeTapToPayPlugin(
  globalObj: any = globalThis,
): LegzTapToPayPlugin | null {
  const cap = globalObj?.Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  const plugin = cap?.Plugins?.LegzTapToPay ?? cap?.registerPlugin?.("LegzTapToPay");
  if (!plugin || typeof plugin.collectPayment !== "function") return null;
  return plugin as LegzTapToPayPlugin;
}

export const WEB_TAP_UNAVAILABLE_REASON =
  "Tap to Pay needs the Legz app on a supported phone (iPhone XS or newer, or an NFC Android phone). In the browser, use Square Terminal, a payment link, or cash.";

export function createTapToPayCollector(
  plugin: LegzTapToPayPlugin | null = getNativeTapToPayPlugin(),
): PaymentCollector & {
  collect(sale: PosSaleRef): Promise<CollectOutcome>;
} {
  return {
    method: "tap_to_pay",
    label: "Tap to Pay",
    async availability() {
      if (!plugin) return { available: false, reason: WEB_TAP_UNAVAILABLE_REASON };
      try {
        const res = await plugin.isAvailable();
        return res.available
          ? { available: true }
          : { available: false, reason: res.reason || "Tap to Pay is not available on this phone." };
      } catch {
        return { available: false, reason: "Tap to Pay could not be checked on this phone." };
      }
    },
    async collect(sale) {
      if (!plugin) return { status: "unavailable", reason: WEB_TAP_UNAVAILABLE_REASON };
      const avail = await this.availability();
      if (!avail.available) return { status: "unavailable", reason: avail.reason! };
      try {
        const res = await plugin.collectPayment({
          amountCents: sale.totalCents,
          currency: "USD",
          referenceId: String(sale.orderId),
          note: `Legz and Co in-person sale ${sale.orderNumber}`,
        });
        if (!res?.paymentId) return { status: "failed", reason: "Square did not return a payment id." };
        return { status: "paid", paymentId: res.paymentId };
      } catch (err: any) {
        const msg = String(err?.message ?? err ?? "");
        if (/cancel/i.test(msg)) return { status: "cancelled", reason: "Tap was cancelled. No charge was made." };
        return { status: "failed", reason: msg.slice(0, 300) || "Tap to Pay failed. No charge was confirmed." };
      }
    },
  };
}

import { DEFAULT_STORE_SETTINGS, confirmStoreSettings, mergeStoreSettings } from "../storeSettings";

/** Owner-confirmed settings deliberately unlike the old hard-coded 8%/$10/$100. */
export function confirmedSettings() {
  return confirmStoreSettings(
    mergeStoreSettings(DEFAULT_STORE_SETTINGS, {
      contactEmail: "shop@example.test",
      pickup: { enabled: true, location: "Mobile pickup counter", hours: "Mon-Fri 9-5" },
      delivery: { enabled: true, area: "Mobile and Saraland", feeCents: 500 },
      shipping: { enabled: true, feeCents: 700, freeThresholdCents: 7500 },
      taxRateBps: 925,
      turnaround: "3-5 business days",
      ownerAlerts: { email: "owner@example.test" },
      personalization: { nameAddOnFeeCents: 600 },
    }),
    2,
  );
}

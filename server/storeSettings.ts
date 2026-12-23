import { z } from "zod";

/**
 * Owner Simple Mode store rules.
 *
 * Persisted as JSON in systemSettings under `owner_store_settings`.
 * Defaults are deliberately unset: Heather/Randy must confirm real pickup,
 * delivery, shipping, tax, turnaround, contact, and alert values before the
 * store can be published. Nothing here invents business facts.
 */
export const OWNER_STORE_SETTINGS_KEY = "owner_store_settings";
export const OWNER_PUBLISH_STATE_KEY = "owner_publish_state";

const nullableText = (max: number) =>
  z.string().trim().min(1).max(max).nullable();
const nullableEmail = z.string().trim().email().max(320).nullable();
const nullablePhone = z
  .string()
  .trim()
  .min(7)
  .max(32)
  .regex(/^[+()\-.\s\d]+$/, "Phone number contains unsupported characters")
  .nullable();
const nullableCents = z.number().int().min(0).max(1_000_000).nullable();

export const storeSettingsSchema = z
  .object({
    version: z.literal(1),
    contactPhone: nullablePhone,
    contactEmail: nullableEmail,
    pickup: z
      .object({
        enabled: z.boolean(),
        location: nullableText(500),
        hours: nullableText(500),
      })
      .strict(),
    delivery: z
      .object({
        enabled: z.boolean(),
        area: nullableText(1000),
        feeCents: nullableCents,
      })
      .strict(),
    shipping: z
      .object({
        enabled: z.boolean(),
        feeCents: nullableCents,
        freeThresholdCents: nullableCents,
      })
      .strict(),
    /** Basis points: 800 = 8.00%. Null means owner has not confirmed tax. */
    taxRateBps: z.number().int().min(0).max(3000).nullable(),
    turnaround: nullableText(500),
    policies: z
      .object({
        refund: nullableText(10000),
        privacy: nullableText(10000),
        terms: nullableText(10000),
      })
      .strict(),
    saleBanner: z
      .object({
        enabled: z.boolean(),
        text: nullableText(255),
      })
      .strict(),
    /**
     * Paid name/personalization add-on, per item. Null = owner has not set
     * a price, so a paid name add-on cannot be sold (checkout blocks plainly
     * instead of silently charging $0). Defaulted so settings persisted
     * before this field existed still parse.
     */
    personalization: z
      .object({
        nameAddOnFeeCents: nullableCents,
      })
      .strict()
      .default({ nameAddOnFeeCents: null }),
    ownerAlerts: z
      .object({
        email: nullableEmail,
        phone: nullablePhone,
      })
      .strict(),
    storeRulesConfirmed: z.boolean(),
    confirmedAt: z.string().datetime().nullable(),
    confirmedByUserId: z.number().int().positive().nullable(),
  })
  .strict();

export type StoreSettings = z.infer<typeof storeSettingsSchema>;

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  version: 1,
  contactPhone: null,
  contactEmail: null,
  pickup: { enabled: false, location: null, hours: null },
  delivery: { enabled: false, area: null, feeCents: null },
  shipping: { enabled: false, feeCents: null, freeThresholdCents: null },
  taxRateBps: null,
  turnaround: null,
  policies: { refund: null, privacy: null, terms: null },
  saleBanner: { enabled: false, text: null },
  personalization: { nameAddOnFeeCents: null },
  ownerAlerts: { email: null, phone: null },
  storeRulesConfirmed: false,
  confirmedAt: null,
  confirmedByUserId: null,
};

const partialNullableText = (max: number) => nullableText(max).optional();
const partialNullableEmail = nullableEmail.optional();
const partialNullablePhone = nullablePhone.optional();
const partialNullableCents = nullableCents.optional();

export const storeSettingsPatchSchema = z
  .object({
    contactPhone: partialNullablePhone,
    contactEmail: partialNullableEmail,
    pickup: z
      .object({
        enabled: z.boolean().optional(),
        location: partialNullableText(500),
        hours: partialNullableText(500),
      })
      .strict()
      .optional(),
    delivery: z
      .object({
        enabled: z.boolean().optional(),
        area: partialNullableText(1000),
        feeCents: partialNullableCents,
      })
      .strict()
      .optional(),
    shipping: z
      .object({
        enabled: z.boolean().optional(),
        feeCents: partialNullableCents,
        freeThresholdCents: partialNullableCents,
      })
      .strict()
      .optional(),
    taxRateBps: z.number().int().min(0).max(3000).nullable().optional(),
    turnaround: partialNullableText(500),
    policies: z
      .object({
        refund: partialNullableText(10000),
        privacy: partialNullableText(10000),
        terms: partialNullableText(10000),
      })
      .strict()
      .optional(),
    saleBanner: z
      .object({
        enabled: z.boolean().optional(),
        text: partialNullableText(255),
      })
      .strict()
      .optional(),
    personalization: z
      .object({
        nameAddOnFeeCents: partialNullableCents,
      })
      .strict()
      .optional(),
    ownerAlerts: z
      .object({
        email: partialNullableEmail,
        phone: partialNullablePhone,
      })
      .strict()
      .optional(),
  })
  .strict();

export type StoreSettingsPatch = z.infer<typeof storeSettingsPatchSchema>;

/** Parse persisted JSON fail-closed; corrupt settings never become defaults. */
export function parseStoreSettings(value: unknown): StoreSettings {
  const parsed = storeSettingsSchema.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      "owner_store_settings is invalid: " +
        parsed.error.issues.map((i) => `${i.path.join(".") || "root"} ${i.message}`).join("; "),
    );
  }
  return parsed.data;
}

export function mergeStoreSettings(
  current: StoreSettings,
  patch: StoreSettingsPatch,
): StoreSettings {
  const next: StoreSettings = {
    ...current,
    ...patch,
    pickup: { ...current.pickup, ...(patch.pickup ?? {}) },
    delivery: { ...current.delivery, ...(patch.delivery ?? {}) },
    shipping: { ...current.shipping, ...(patch.shipping ?? {}) },
    policies: { ...current.policies, ...(patch.policies ?? {}) },
    saleBanner: { ...current.saleBanner, ...(patch.saleBanner ?? {}) },
    personalization: { ...current.personalization, ...(patch.personalization ?? {}) },
    ownerAlerts: { ...current.ownerAlerts, ...(patch.ownerAlerts ?? {}) },
    // Any rule edit requires a fresh explicit confirmation before publish.
    storeRulesConfirmed: false,
    confirmedAt: null,
    confirmedByUserId: null,
  };
  return parseStoreSettings(next);
}

/** Plain-English blockers that must be fixed before rules can be confirmed. */
export function storeSettingsBlockers(settings: StoreSettings): string[] {
  const blockers: string[] = [];
  if (!settings.contactPhone && !settings.contactEmail) {
    blockers.push("Add a customer contact phone number or email.");
  }
  if (!settings.pickup.enabled && !settings.delivery.enabled && !settings.shipping.enabled) {
    blockers.push("Turn on pickup, local delivery, or shipping.");
  }
  if (settings.pickup.enabled && (!settings.pickup.location || !settings.pickup.hours)) {
    blockers.push("Add the pickup location and pickup hours.");
  }
  if (settings.delivery.enabled && (!settings.delivery.area || settings.delivery.feeCents === null)) {
    blockers.push("Add the local delivery area and delivery fee.");
  }
  if (settings.shipping.enabled && settings.shipping.feeCents === null) {
    blockers.push("Add the shipping fee.");
  }
  if (
    settings.shipping.freeThresholdCents !== null &&
    settings.shipping.feeCents !== null &&
    settings.shipping.freeThresholdCents < settings.shipping.feeCents
  ) {
    blockers.push("Free-shipping threshold cannot be lower than the shipping fee.");
  }
  if (settings.taxRateBps === null) blockers.push("Confirm the tax rate.");
  if (!settings.turnaround) blockers.push("Add the turnaround time customers should expect.");
  if (!settings.ownerAlerts.email && !settings.ownerAlerts.phone) {
    blockers.push("Add an owner alert email or phone number for new orders.");
  }
  if (settings.saleBanner.enabled && !settings.saleBanner.text) {
    blockers.push("Add sale banner text or turn the sale banner off.");
  }
  return blockers;
}

export function confirmStoreSettings(
  settings: StoreSettings,
  actorUserId: number,
  now = new Date(),
): StoreSettings {
  const blockers = storeSettingsBlockers(settings);
  if (blockers.length) {
    throw new Error(blockers.join(" "));
  }
  return parseStoreSettings({
    ...settings,
    storeRulesConfirmed: true,
    confirmedAt: now.toISOString(),
    confirmedByUserId: actorUserId,
  });
}

import { safeError } from "./logRedact";
import { TRPCError } from "@trpc/server";
import { eq } from "drizzle-orm";
import { auditLogs, systemSettings } from "../drizzle/schema";
import {
  APPEARANCE_SETTINGS_KEY,
  DEFAULT_APPEARANCE,
  appearanceSettingsSchema,
  parseAppearanceSettings,
  type AppearanceSettings,
} from "../shared/appearance";
import { getDb } from "./db";
import type { OwnerActor } from "./ownerSimple";

/**
 * Appearance persistence. Role gate lives in the router (adminProcedure =
 * management_admin owner + super_admin developer; Lane C may rename roles —
 * this module only needs an authenticated admin actor for the audit trail).
 * Storefront reads never fail the page: missing DB / corrupt JSON serve the
 * brand default. Writes fail closed so a save is never silently lost.
 */
export async function getAppearanceSettings(): Promise<AppearanceSettings> {
  try {
    const db = await getDb();
    if (!db) return DEFAULT_APPEARANCE;
    const [row] = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, APPEARANCE_SETTINGS_KEY))
      .limit(1);
    if (!row?.value) return DEFAULT_APPEARANCE;
    return parseAppearanceSettings(JSON.parse(row.value));
  } catch (err) {
    console.error("[appearance] unreadable settings - serving brand default", safeError(err));
    return DEFAULT_APPEARANCE;
  }
}

async function saveAppearance(
  actor: OwnerActor,
  settings: AppearanceSettings,
  action: string,
): Promise<AppearanceSettings> {
  const parsed = appearanceSettingsSchema.safeParse(settings);
  if (!parsed.success) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: parsed.error.issues.map((i) => i.message).join(" "),
    });
  }
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "INTERNAL_SERVER_ERROR",
      message: "Database unavailable — appearance changes were not saved.",
    });
  }
  await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, APPEARANCE_SETTINGS_KEY))
      .limit(1);
    const value = JSON.stringify(parsed.data);
    if (existing) {
      await tx
        .update(systemSettings)
        .set({ value, type: "json", updatedAt: new Date() })
        .where(eq(systemSettings.key, APPEARANCE_SETTINGS_KEY));
    } else {
      await tx
        .insert(systemSettings)
        .values({ key: APPEARANCE_SETTINGS_KEY, value, type: "json" });
    }
    await tx.insert(auditLogs).values({
      userId: actor.id,
      action,
      entityType: "appearance_settings",
      changes: parsed.data,
    });
  });
  return parsed.data;
}

export function updateAppearanceSettings(
  actor: OwnerActor,
  settings: AppearanceSettings,
): Promise<AppearanceSettings> {
  return saveAppearance(actor, settings, "OWNER_APPEARANCE_UPDATE");
}

export function resetAppearanceSettings(
  actor: OwnerActor,
): Promise<AppearanceSettings> {
  return saveAppearance(actor, DEFAULT_APPEARANCE, "OWNER_APPEARANCE_RESET");
}

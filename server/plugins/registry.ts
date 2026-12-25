/**
 * Plugin registry: modes persisted as JSON in systemSettings under
 * `plugin_settings` (same pattern as ops_settings / owner_store_settings).
 *
 * Fail-closed rules:
 * - No DB, no row, or a corrupt row  -> every plugin OFF.
 * - A plugin can only leave OFF when its provider env vars are present.
 * - Status reports env-var *names* and presence booleans only, never values.
 * Core routes never import this module; only the plugins router does, so the
 * storefront/cart/orders/Square path has no plugin dependency.
 */
import { eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { systemSettings } from "../../drizzle/schema";
import { getDb } from "../db";
import {
  DEFAULT_PLUGIN_MODES,
  PLUGIN_DEFINITIONS,
  PLUGIN_IDS,
  isPluginId,
  isPluginMode,
  parsePluginModes,
  type PluginId,
  type PluginMode,
} from "@shared/plugins";

export const PLUGIN_SETTINGS_KEY = "plugin_settings";

export interface PluginStatus {
  id: PluginId;
  label: string;
  mode: PluginMode;
  primaryProvider: string;
  fallbackProviders: string[];
  /** Presence only — secret values are never returned. */
  providerConfigured: boolean;
  missingEnv: string[];
  autoScope: string;
  pilotOrder: number;
  description: string;
  category: string;
  customerSurface: string | null;
  credentialGuidance: string;
  requiredEnv: string[];
  /** Effective state after the fail-closed gate. */
  effective: "off" | "not_configured" | "ready";
}

export function providerPresence(
  id: PluginId,
  env: NodeJS.ProcessEnv = process.env,
): { configured: boolean; missingEnv: string[] } {
  const missingEnv = PLUGIN_DEFINITIONS[id].requiredEnv.filter((name) => !env[name]?.trim());
  return { configured: missingEnv.length === 0, missingEnv };
}

export function buildPluginStatus(
  modes: Record<PluginId, PluginMode>,
  env: NodeJS.ProcessEnv = process.env,
): PluginStatus[] {
  return PLUGIN_IDS.map((id) => {
    const def = PLUGIN_DEFINITIONS[id];
    const { configured, missingEnv } = providerPresence(id, env);
    const mode = modes[id] ?? "OFF";
    const effective: PluginStatus["effective"] =
      mode === "OFF" ? "off" : configured ? "ready" : "not_configured";
    return {
      id,
      label: def.label,
      mode,
      primaryProvider: def.primaryProvider,
      fallbackProviders: def.fallbackProviders,
      providerConfigured: configured,
      missingEnv,
      autoScope: def.autoScope,
      pilotOrder: def.pilotOrder,
      description: def.description,
      category: def.category,
      customerSurface: def.customerSurface,
      credentialGuidance: def.credentialGuidance,
      requiredEnv: def.requiredEnv,
      effective,
    };
  }).sort((a, b) => a.pilotOrder - b.pilotOrder);
}

/** Pure mode-change validation, shared by the router and tests. */
export function validateModeChange(
  id: unknown,
  mode: unknown,
  env: NodeJS.ProcessEnv = process.env,
): { id: PluginId; mode: PluginMode } {
  if (!isPluginId(id)) {
    throw new TRPCError({ code: "BAD_REQUEST", message: `Unknown plugin id: ${String(id)}` });
  }
  if (!isPluginMode(mode)) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: `Invalid plugin mode: ${String(mode)} (expected OFF, DRAFT or AUTO)`,
    });
  }
  if (mode !== "OFF") {
    const { configured, missingEnv } = providerPresence(id, env);
    if (!configured) {
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: `${id} cannot leave OFF: provider not configured (missing ${missingEnv.join(", ")}). No signup or credential has been created.`,
      });
    }
  }
  return { id, mode };
}

export async function getPluginModes(): Promise<Record<PluginId, PluginMode>> {
  try {
    const db = await getDb();
    if (!db) return { ...DEFAULT_PLUGIN_MODES };
    const rows = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, PLUGIN_SETTINGS_KEY))
      .limit(1);
    if (!rows[0]) return { ...DEFAULT_PLUGIN_MODES };
    return parsePluginModes(rows[0].value);
  } catch {
    // Fail closed: an unreadable settings row turns everything OFF, never on.
    return { ...DEFAULT_PLUGIN_MODES };
  }
}

export async function getPluginStatus(): Promise<PluginStatus[]> {
  return buildPluginStatus(await getPluginModes());
}

/**
 * Credential details are Developer-only (docs/ROLES.md: modules.credentials).
 * Owner still needs mode + configured/not, so strip env names and setup
 * guidance for modules that have credentials; internal modules (blog) keep
 * their plain-English guidance.
 */
export function redactPluginStatusForRole(status: PluginStatus[], role: string | null | undefined): PluginStatus[] {
  if (role === "super_admin") return status;
  return status.map((p) =>
    p.requiredEnv.length === 0
      ? p
      : { ...p, requiredEnv: [], missingEnv: [], credentialGuidance: "Developer plugs this in through hosting settings." },
  );
}

export async function setPluginMode(id: unknown, mode: unknown): Promise<PluginStatus[]> {
  const change = validateModeChange(id, mode);
  const db = await getDb();
  if (!db) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: "Plugin modes cannot be saved: database is not configured. Nothing was changed; plugins stay OFF.",
    });
  }
  const modes = { ...(await getPluginModes()), [change.id]: change.mode };
  const value = JSON.stringify({ modes });
  const existing = await db
    .select()
    .from(systemSettings)
    .where(eq(systemSettings.key, PLUGIN_SETTINGS_KEY))
    .limit(1);
  if (existing.length) {
    await db.update(systemSettings).set({ value }).where(eq(systemSettings.key, PLUGIN_SETTINGS_KEY));
  } else {
    await db.insert(systemSettings).values({ key: PLUGIN_SETTINGS_KEY, value, type: "json" });
  }
  return buildPluginStatus(modes);
}

/**
 * Gate every adapter call. Throws PRECONDITION_FAILED with an explicit
 * reason — adapters must never return fake success or fake data.
 */
export function assertPluginUsable(
  id: PluginId,
  modes: Record<PluginId, PluginMode>,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if ((modes[id] ?? "OFF") === "OFF") {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `Plugin ${id} is OFF. Core storefront is unaffected.`,
    });
  }
  const { configured, missingEnv } = providerPresence(id, env);
  if (!configured) {
    throw new TRPCError({
      code: "PRECONDITION_FAILED",
      message: `Plugin ${id} is not configured (missing ${missingEnv.join(", ")}). No provider account or credential exists yet.`,
    });
  }
}

/**
 * Customer-side module visibility: a surface renders only when the module
 * is AUTO and configured. OFF/DRAFT/unconfigured = invisible, no claims.
 * Returns ids + booleans only — safe for public procedures.
 */
export function publicModuleVisibility(
  modes: Record<PluginId, PluginMode>,
  env: NodeJS.ProcessEnv = process.env,
): { id: PluginId; customerSurface: string; visible: boolean }[] {
  return PLUGIN_IDS.filter((id) => PLUGIN_DEFINITIONS[id].customerSurface).map((id) => ({
    id,
    customerSurface: PLUGIN_DEFINITIONS[id].customerSurface as string,
    visible: modes[id] === "AUTO" && providerPresence(id, env).configured,
  }));
}

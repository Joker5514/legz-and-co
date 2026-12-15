import { Pencil, Power, Zap, type LucideIcon } from "lucide-react";

export type Mode = "off" | "draft" | "auto";

/** AI-facing surfaces start in DRAFT. Nothing switches to AUTO without an explicit owner action. */
export const DEFAULT_AI_MODE: Mode = "draft";

export const MODES: readonly Mode[] = ["off", "draft", "auto"] as const;

/**
 * Each mode differs in shape (border style), icon and word, so it reads the
 * same in greyscale or to a screen reader.
 */
export const MODE_META: Record<Mode, { label: string; icon: LucideIcon; shape: "solid-outline" | "dashed-hatched" | "solid-fill"; description: string }> = {
  off: { label: "OFF", icon: Power, shape: "solid-outline", description: "Off: nothing is sent" },
  draft: { label: "DRAFT", icon: Pencil, shape: "dashed-hatched", description: "Draft: replies wait for owner approval" },
  auto: { label: "AUTO", icon: Zap, shape: "solid-fill", description: "Auto: replies send without review" },
};

export function isMode(v: unknown): v is Mode {
  return v === "off" || v === "draft" || v === "auto";
}

/** Unknown or missing values fall back to DRAFT, never AUTO. */
export function normalizeMode(v: unknown): Mode {
  return isMode(v) ? v : DEFAULT_AI_MODE;
}

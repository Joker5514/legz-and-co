export const PERSONALIZATION_MAX = 20;

export type Personalization = {
  text: string;
};

/** Pull the shopper-entered personalization text from stored cart/order JSON. */
export function personalizationText(data: unknown): string {
  if (!data) return "";
  if (typeof data === "string") return data.trim();
  if (typeof data === "object") {
    const rec = data as Record<string, unknown>;
    for (const key of ["text", "personalization", "name", "customText"]) {
      const v = rec[key];
      if (typeof v === "string" && v.trim()) return v.trim();
    }
  }
  return "";
}

export function personalizationPayload(text: string): Personalization | undefined {
  const trimmed = text.trim().slice(0, PERSONALIZATION_MAX);
  return trimmed ? { text: trimmed } : undefined;
}

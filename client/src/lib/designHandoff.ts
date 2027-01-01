/**
 * Design hand-off between the AI generator / design chat and the
 * customizer / design studio. Previously "Finish in design studio"
 * navigated with no design or prompt, silently dropping the customer's
 * work. The hand-off now travels in the URL (shareable, survives a
 * reload) and in sessionStorage (survives long data-URI designs that
 * must not be stuffed into a URL).
 */
export type DesignHandoff = {
  designUrl?: string;
  prompt?: string;
  style?: string;
};

const STORAGE_KEY = "legz-design-handoff";
const MAX_PROMPT = 500;
const MAX_STYLE = 80;
/** URLs longer than this stay in sessionStorage only. */
const MAX_URL_DESIGN = 1800;

/** Only http(s), root-relative, or image data URIs may ride along. */
export function isSafeDesignUrl(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim()) return false;
  const url = value.trim();
  return (
    /^https?:\/\/[^\s"'<>]+$/i.test(url) ||
    /^\/(?!\/)[^\s"'<>]*$/.test(url) ||
    /^data:image\/(png|jpe?g|webp|gif|svg\+xml);/i.test(url)
  );
}

export function normalizeHandoff(input: DesignHandoff | null | undefined): DesignHandoff {
  if (!input) return {};
  const out: DesignHandoff = {};
  if (isSafeDesignUrl(input.designUrl)) out.designUrl = input.designUrl.trim();
  if (typeof input.prompt === "string" && input.prompt.trim()) {
    out.prompt = input.prompt.trim().slice(0, MAX_PROMPT);
  }
  if (typeof input.style === "string" && input.style.trim()) {
    out.style = input.style.trim().slice(0, MAX_STYLE);
  }
  return out;
}

export function handoffFromSearch(search: string): DesignHandoff {
  const q = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  return normalizeHandoff({
    designUrl: q.get("design") ?? undefined,
    prompt: q.get("prompt") ?? undefined,
    style: q.get("style") ?? undefined,
  });
}

/** Build a target path carrying the hand-off (long designs stay in storage). */
export function handoffPath(base: string, input: DesignHandoff): string {
  const handoff = normalizeHandoff(input);
  const q = new URLSearchParams();
  if (handoff.designUrl && handoff.designUrl.length <= MAX_URL_DESIGN) {
    q.set("design", handoff.designUrl);
  }
  if (handoff.prompt) q.set("prompt", handoff.prompt);
  if (handoff.style) q.set("style", handoff.style);
  const qs = q.toString();
  return qs ? `${base}?${qs}` : base;
}

export function saveHandoff(input: DesignHandoff): DesignHandoff {
  const handoff = normalizeHandoff(input);
  try {
    if (Object.keys(handoff).length > 0) {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(handoff));
    }
  } catch {
    // Storage full/blocked: the URL hand-off still carries prompt/style.
  }
  return handoff;
}

export function loadHandoff(search?: string): DesignHandoff {
  const fromUrl = search ? handoffFromSearch(search) : {};
  let stored: DesignHandoff = {};
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) stored = normalizeHandoff(JSON.parse(raw) as DesignHandoff);
  } catch {
    stored = {};
  }
  // URL wins field-by-field; storage fills in a design too long for the URL.
  return normalizeHandoff({ ...stored, ...fromUrl });
}

/**
 * Log redaction (audit High): error objects from DB drivers, HTTP clients
 * and providers routinely embed connection strings, bearer tokens and
 * API keys. Anything logged must pass through here first so secrets and
 * customer PII never land in host logs.
 */

const PATTERNS: Array<[RegExp, string]> = [
  // URL credentials: scheme://user:password@host
  [/([a-z][a-z0-9+.-]*:\/\/)[^/@\s:]+:[^/@\s]+@/gi, "$1[redacted]@"],
  // Authorization headers / bearer tokens
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 [redacted]"],
  // key=value / "key": "value" secret assignments
  [
    /((?:api[_-]?key|access[_-]?token|refresh[_-]?token|secret|password|passwd|authorization|cookie|signature|private[_-]?key)["']?\s*[:=]\s*["']?)[^"'\s,}\]]+/gi,
    "$1[redacted]",
  ],
  // JWTs
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[redacted-jwt]"],
  // Common provider key shapes (OpenAI-style, Square, AWS access key id)
  [/\bsk-[A-Za-z0-9_-]{16,}\b/g, "[redacted-key]"],
  [/\bEAAA[A-Za-z0-9_-]{20,}\b/g, "[redacted-key]"],
  [/\bAKIA[0-9A-Z]{16}\b/g, "[redacted-key]"],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, "[redacted-key]"],
  // Emails (customer PII)
  [/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[redacted-email]"],
  // Phone numbers (US-ish, with separators or +1)
  [/(?:\+?1[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g, "[redacted-phone]"],
];

export function redactSecrets(text: string): string {
  let out = text;
  for (const [pattern, replacement] of PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

/**
 * Render an unknown thrown value as a single redacted log string.
 * Keeps the error name/message (useful) and drops stacks/objects that
 * may carry request bodies, headers or credentials.
 */
export function safeError(err: unknown): string {
  if (err instanceof Error) {
    const code = (err as { code?: unknown }).code;
    const suffix = typeof code === "string" || typeof code === "number" ? ` (${code})` : "";
    return redactSecrets(`${err.name}: ${err.message}${suffix}`).slice(0, 500);
  }
  if (typeof err === "string") return redactSecrets(err).slice(0, 500);
  try {
    return redactSecrets(JSON.stringify(err) ?? String(err)).slice(0, 500);
  } catch {
    return "[unserializable error]";
  }
}

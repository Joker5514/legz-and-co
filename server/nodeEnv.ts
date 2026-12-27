/**
 * NODE_ENV fail-closed (audit High): only an explicit "development" or
 * "test" is a non-production environment. Unset, "staging", or a typo
 * ("prod", "Production ") must behave like production — production env
 * validation runs, mock/demo stays off, HSTS is sent, static files are
 * served — instead of silently booting with dev-grade checks.
 */
export function nodeEnv(env: NodeJS.ProcessEnv = process.env): string {
  return (env.NODE_ENV ?? "").trim().toLowerCase();
}

/** Explicit local development only. */
export function isDevelopmentEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return nodeEnv(env) === "development";
}

/** Test runner only. */
export function isTestEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return nodeEnv(env) === "test";
}

/**
 * Production-grade behavior applies everywhere except explicit
 * development/test. This is the gate for env validation, HSTS and
 * mock/demo features.
 */
export function isProductionLikeEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  const value = nodeEnv(env);
  return value !== "development" && value !== "test";
}

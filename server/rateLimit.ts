/**
 * In-memory fixed-window rate limiting + daily AI budget (audit High:
 * LLM/webhook rate/budget). Per-instance only — resets on restart and is
 * not shared across replicas; move to DB/Redis before horizontal scale.
 * The point is a hard cost/abuse ceiling on every paid-AI and inbound
 * webhook path, including paths an attacker can drive without an account
 * (webhooks) or with many cheap accounts (assistant/design).
 */
import { TRPCError } from "@trpc/server";

const hits = new Map<string, { count: number; resetAt: number }>();

/** Positive integer env value; invalid/unset falls back, never disables. */
export function positiveIntEnv(
  name: string,
  fallback: number,
  env: NodeJS.ProcessEnv = process.env,
): number {
  const raw = env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * Consume one unit from `key`'s bucket. Returns true when the caller is
 * OVER the limit (request must be refused / degraded), false when allowed.
 * A limit of 0 means "feature off" and always refuses.
 */
export function rateLimited(
  key: string,
  limit: number,
  windowMs = 60_000,
  now = Date.now(),
): boolean {
  if (limit <= 0) return true;
  // Bound memory: sweep expired buckets when the map gets large.
  if (hits.size > 10_000) {
    hits.forEach((v, k) => { if (v.resetAt <= now) hits.delete(k); });
  }
  const bucket = hits.get(key);
  if (!bucket || bucket.resetAt <= now) {
    hits.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  bucket.count += 1;
  return bucket.count > limit;
}

export function resetRateLimitsForTests(): void {
  hits.clear();
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Global daily budget for paid AI calls (LLM + image generation), shared
 * across every surface so no single route can drain the account.
 * AI_DAILY_BUDGET_GLOBAL overrides; invalid values fall back, never off.
 * Returns true when the budget is exhausted.
 */
export function aiBudgetExhausted(
  cost = 1,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const limit = positiveIntEnv("AI_DAILY_BUDGET_GLOBAL", 1000, env);
  let over = false;
  for (let i = 0; i < cost; i++) {
    if (rateLimited("ai-budget:global", limit, DAY_MS)) over = true;
  }
  return over;
}

/** Throw TOO_MANY_REQUESTS when the global AI budget is exhausted. */
export function assertAiBudget(cost = 1): void {
  if (aiBudgetExhausted(cost)) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Daily AI budget reached; please try again tomorrow.",
    });
  }
}

/**
 * Store-wide daily cap for AI image renders across the whole provider
 * chain (NVIDIA free credits first, then Gemini ~$0.039/render, then the
 * generic provider). IMAGE_DAILY_LIMIT_GLOBAL overrides;
 * GEMINI_IMAGE_DAILY_LIMIT_GLOBAL remains a working alias (the new name
 * wins when both are valid). Default 100/day (~$3.90/day worst case if
 * every render lands on Gemini). Invalid values fall back, never disable
 * the cap. Demo renders must not call this.
 */
export function imageDailyLimit(env: NodeJS.ProcessEnv = process.env): number {
  const primary = env.IMAGE_DAILY_LIMIT_GLOBAL;
  if (primary !== undefined && primary.trim() !== "") {
    const n = Number(primary);
    if (Number.isInteger(n) && n > 0) return n;
  }
  return positiveIntEnv("GEMINI_IMAGE_DAILY_LIMIT_GLOBAL", 100, env);
}

/** Returns true when the store-wide daily image cap is exhausted. */
export function imageDailyBudgetExhausted(
  cost = 1,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const limit = imageDailyLimit(env);
  let over = false;
  for (let i = 0; i < cost; i++) {
    if (rateLimited("image-budget:global", limit, DAY_MS)) over = true;
  }
  return over;
}

/** Throw TOO_MANY_REQUESTS when the paid-image daily cap is exhausted. */
export function assertImageDailyBudget(cost = 1, env: NodeJS.ProcessEnv = process.env): void {
  if (imageDailyBudgetExhausted(cost, env)) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Daily AI image limit reached for the store — try again tomorrow.",
    });
  }
}

/**
 * Per-identity burst limit for authenticated AI procedures.
 * Throws TOO_MANY_REQUESTS when over.
 */
export function assertAiRateLimit(
  scope: string,
  identity: string | number,
  limit: number,
  windowMs = 60_000,
): void {
  if (rateLimited(`ai:${scope}:${identity}`, limit, windowMs)) {
    throw new TRPCError({
      code: "TOO_MANY_REQUESTS",
      message: "Too many AI requests; please wait a minute and try again.",
    });
  }
}

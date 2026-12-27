/**
 * Money gates (Dec 26 swarm audit Highs 1-2): publish/resume must never go
 * live on demo/sandbox payments, and the env credentials that actually
 * charge must be the same Square merchant/location Heather connected via
 * OAuth. Disconnecting Square pauses env checkout until a matching
 * connection is restored. Pure helpers first; DB helpers fail closed.
 */
import { desc, eq } from "drizzle-orm";
import { squareConnections, systemSettings } from "../drizzle/schema";
import { getDb } from "./db";
import { validateSquareConfig } from "./pricing";

export const MONEY_GATE_PAUSE_KEY = "money_gate_pause";

export interface MoneyGatePause {
  paused: boolean;
  reason: string | null;
  at: string | null;
}

export function parseMoneyGatePause(value: unknown): MoneyGatePause {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { paused: false, reason: null, at: null };
  }
  const v = value as Record<string, unknown>;
  return {
    paused: v.paused === true,
    reason: typeof v.reason === "string" ? v.reason : null,
    at: typeof v.at === "string" ? v.at : null,
  };
}

/**
 * Real-payment readiness for publish/resume/rollback-to-live.
 * Production hosts (incl. staging on NODE_ENV=production) must charge real
 * Square production money before the store may call itself live; demo or
 * sandbox publish is exactly audit High 1. Local dev/test may publish in
 * demo so the owner flow stays exercisable without real credentials.
 */
export function paymentReadinessProblems(env: NodeJS.ProcessEnv = process.env): string[] {
  if ((env.NODE_ENV ?? "").trim().toLowerCase() !== "production") return [];
  const problems: string[] = [];
  if ((env.PAYMENT_MODE ?? "").trim().toLowerCase() !== "square") {
    problems.push("PAYMENT_MODE must be square before publishing live sales (demo mode never charges)");
  }
  if ((env.SQUARE_ENVIRONMENT ?? "").trim().toLowerCase() !== "production") {
    problems.push("SQUARE_ENVIRONMENT must be production before publishing live sales (sandbox links do not take real money)");
  }
  if (!(env.SQUARE_MERCHANT_ID ?? "").trim()) {
    problems.push("SQUARE_MERCHANT_ID is required before publishing so checkout can be matched to the connected Square merchant");
  }
  problems.push(...validateSquareConfig(env));
  return Array.from(new Set(problems));
}

export interface SquareIdentity {
  merchantId: string | null;
  locationId: string | null;
}

/**
 * Env-vs-OAuth identity match (audit High 2). Only compares fields both
 * sides actually claim; a connected OAuth merchant/location that disagrees
 * with the charging env credentials is a hard mismatch. When OAuth is
 * configured/connected, missing env identity is also a mismatch in
 * production (readiness above names SQUARE_MERCHANT_ID separately).
 */
export function squareIdentityProblems(input: {
  env: NodeJS.ProcessEnv;
  connection: SquareIdentity | null;
  oauthConfigured: boolean;
}): string[] {
  const problems: string[] = [];
  const envMerchant = (input.env.SQUARE_MERCHANT_ID ?? "").trim() || null;
  const envLocation = (input.env.SQUARE_LOCATION_ID ?? "").trim() || null;
  const production = (input.env.NODE_ENV ?? "").trim().toLowerCase() === "production";
  if (input.connection?.merchantId && envMerchant && input.connection.merchantId !== envMerchant) {
    problems.push("Connected Square merchant does not match SQUARE_MERCHANT_ID; checkout would settle to a different Square account");
  }
  if (input.connection?.locationId && envLocation && input.connection.locationId !== envLocation) {
    problems.push("Chosen Square location does not match SQUARE_LOCATION_ID; checkout would settle to a different location");
  }
  if (production && (input.oauthConfigured || input.connection)) {
    if (!input.connection?.merchantId) {
      problems.push("Square is not connected; connect Heather's Square before publishing live sales");
    } else if (!input.connection.locationId) {
      problems.push("Choose the Square location that receives payouts before publishing live sales");
    }
    if (input.connection?.merchantId && !envMerchant) {
      problems.push("SQUARE_MERCHANT_ID must be set to the connected Square merchant before publishing");
    }
    if (input.connection?.locationId && !envLocation) {
      problems.push("SQUARE_LOCATION_ID must be set to the chosen Square location before publishing");
    }
  }
  return problems;
}

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

async function readPause(db: Db): Promise<MoneyGatePause> {
  const [row] = await db.select().from(systemSettings)
    .where(eq(systemSettings.key, MONEY_GATE_PAUSE_KEY)).limit(1);
  if (!row) return { paused: false, reason: null, at: null };
  // Corrupt pause state fails closed: never silently resume charging.
  return parseMoneyGatePause(JSON.parse(row.value ?? "null"));
}

export async function getMoneyGatePause(db?: Db): Promise<MoneyGatePause> {
  const database = db ?? (await getDb());
  if (!database) return { paused: true, reason: "database_unavailable", at: null };
  return readPause(database);
}

export async function setMoneyGatePause(
  tx: any,
  pause: MoneyGatePause,
): Promise<void> {
  const [row] = await tx.select().from(systemSettings)
    .where(eq(systemSettings.key, MONEY_GATE_PAUSE_KEY)).limit(1);
  const value = JSON.stringify(pause);
  if (row) {
    await tx.update(systemSettings).set({ value, type: "json", updatedAt: new Date() })
      .where(eq(systemSettings.key, MONEY_GATE_PAUSE_KEY));
  } else {
    await tx.insert(systemSettings).values({ key: MONEY_GATE_PAUSE_KEY, value, type: "json" });
  }
}

/**
 * Full publish gate: env readiness + OAuth/env identity + disconnect pause.
 * Throws on unreadable DB state (caller turns it into a plain refusal).
 */
export async function publishPaymentProblems(
  env: NodeJS.ProcessEnv = process.env,
  db?: Db,
): Promise<string[]> {
  const problems = paymentReadinessProblems(env);
  const database = db ?? (await getDb());
  if (!database) return [...problems, "Database unavailable; payment readiness cannot be verified"];
  const [connection] = await database.select().from(squareConnections)
    .where(eq(squareConnections.status, "connected"))
    .orderBy(desc(squareConnections.updatedAt)).limit(1);
  const oauthConfigured = !!env.SQUARE_OAUTH_CLIENT_ID?.trim();
  problems.push(...squareIdentityProblems({
    env,
    connection: connection
      ? { merchantId: connection.merchantId ?? null, locationId: connection.locationId ?? null }
      : null,
    oauthConfigured,
  }));
  const pause = await readPause(database);
  if (pause.paused) {
    problems.push(
      "Payments are paused (" + (pause.reason ?? "money gate") +
      "); reconnect the matching Square account before publishing live sales",
    );
  }
  return Array.from(new Set(problems));
}

/**
 * Checkout-side gate used by isPaymentsPaused: disconnect pause or an
 * env/OAuth identity mismatch pauses charging even if the store is live.
 * No connection row at all is not a pause by itself (env-only demo/dev and
 * pre-connect staging keep working; publish is where identity is proven).
 */
export async function moneyGateBlocksCheckout(
  env: NodeJS.ProcessEnv = process.env,
  db?: Db,
): Promise<boolean> {
  const database = db ?? (await getDb());
  if (!database) return true;
  if ((await readPause(database)).paused) return true;
  const [connection] = await database.select().from(squareConnections)
    .where(eq(squareConnections.status, "connected"))
    .orderBy(desc(squareConnections.updatedAt)).limit(1);
  if (!connection) return false;
  return squareIdentityProblems({
    env,
    connection: { merchantId: connection.merchantId ?? null, locationId: connection.locationId ?? null },
    oauthConfigured: !!env.SQUARE_OAUTH_CLIENT_ID?.trim(),
  }).length > 0;
}

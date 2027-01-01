/**
 * Production environment validation (fail closed).
 *
 * Demo/dev boot with blank values exactly as before — this validator only
 * runs when NODE_ENV=production (wired in server/_core/index.ts), plus the
 * Square shape check in pricing.ts which runs in every environment.
 *
 * Problems name variables only, never values, in plain English so the
 * owner/handoff person can fix hosting env without reading code.
 * Full classification of every key: docs/ENV_MATRIX.md.
 */
import { validateServerSecrets } from "./_core/security";

const present = (env: NodeJS.ProcessEnv, name: string) => !!env[name]?.trim();

function isUrl(value: string, protocols: string[]): boolean {
  try {
    const url = new URL(value.trim());
    return protocols.includes(url.protocol) && !/your[-_]?domain/i.test(url.hostname);
  } catch {
    return false;
  }
}

/** 32-byte key as base64 or 64-char hex (same rule as squareConnect). */
function isTokenEncryptionKey(raw: string | undefined): boolean {
  const value = (raw ?? "").trim();
  if (/^[0-9a-fA-F]{64}$/.test(value)) return true;
  if (!value) return false;
  try {
    return Buffer.from(value, "base64").length === 32;
  } catch {
    return false;
  }
}

/** If any key of a feature group is set, the whole group must be set. */
function partialGroup(
  env: NodeJS.ProcessEnv,
  label: string,
  keys: string[],
  problems: string[],
) {
  const set = keys.filter((k) => present(env, k));
  if (set.length && set.length < keys.length) {
    const missing = keys.filter((k) => !present(env, k));
    problems.push(
      `${label} is partially configured; missing ${missing.join(", ")}. ` +
        `Set the complete group or remove the ${label} values to leave it off.`,
    );
  }
}

export function validateProductionEnv(
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const problems: string[] = [...validateServerSecrets(env)];

  // --- Required in production: core ---
  if (!present(env, "DATABASE_URL")) {
    problems.push("DATABASE_URL is required in production (MySQL connection string)");
  } else if (!isUrl(env.DATABASE_URL!, ["mysql:", "mysql2:"])) {
    problems.push("DATABASE_URL must be a valid mysql:// connection string");
  }
  if (!present(env, "VITE_APP_ID")) problems.push("VITE_APP_ID is required in production");
  if (!present(env, "DEVELOPER_OPEN_ID") && !present(env, "OWNER_OPEN_ID")) {
    problems.push("DEVELOPER_OPEN_ID (or legacy OWNER_OPEN_ID) is required in production — see docs/ROLES.md");
  }
  for (const name of ["OAUTH_SERVER_URL", "VITE_OAUTH_PORTAL_URL"] as const) {
    if (!present(env, name)) problems.push(`${name} is required in production`);
    else if (!isUrl(env[name]!, ["https:"])) {
      problems.push(`${name} must be a valid https:// URL`);
    }
  }
  if (!present(env, "PUBLIC_BASE_URL") && !present(env, "VITE_FRONTEND_URL")) {
    problems.push(
      "PUBLIC_BASE_URL (or VITE_FRONTEND_URL) is required in production so checkout redirects and links point at the real site",
    );
  } else {
    for (const name of ["PUBLIC_BASE_URL", "VITE_FRONTEND_URL"] as const) {
      if (present(env, name) && !isUrl(env[name]!, ["https:"])) {
        problems.push(`${name} must be a valid https:// URL in production`);
      }
    }
  }
  if (present(env, "ENABLE_MOCK_DEMO_ROUTES") && ["1","true","yes","on"].includes(env.ENABLE_MOCK_DEMO_ROUTES!.trim().toLowerCase())) {
    problems.push("ENABLE_MOCK_DEMO_ROUTES must be removed in production (mock/demo routes never run live)");
  }

  // --- Required in production: explicit payment mode ---
  const mode = (env.PAYMENT_MODE ?? "").trim().toLowerCase();
  if (!mode) {
    problems.push("PAYMENT_MODE must be set explicitly in production (demo or square)");
  }
  if (mode === "square" && !present(env, "SQUARE_ENVIRONMENT")) {
    problems.push("SQUARE_ENVIRONMENT is required when PAYMENT_MODE=square (sandbox or production)");
  }
  // Audit High 2: the charging credentials must name their merchant so
  // publish/checkout can prove they match Heather's connected Square.
  // (Sandbox staging may omit it; live publish still requires it plus
  // SQUARE_ENVIRONMENT=production — see server/moneyGates.ts.)
  if (mode === "square" &&
      (env.SQUARE_ENVIRONMENT ?? "").trim().toLowerCase() === "production" &&
      !present(env, "SQUARE_MERCHANT_ID")) {
    problems.push("SQUARE_MERCHANT_ID is required when PAYMENT_MODE=square and SQUARE_ENVIRONMENT=production");
  }
  // Complete Square payment set itself is enforced by validateSquareConfig
  // in every environment; not duplicated here.

  // --- Square connect (OAuth/import): all-or-nothing when enabled ---
  const oauthKeys = [
    "SQUARE_OAUTH_CLIENT_ID",
    "SQUARE_OAUTH_CLIENT_SECRET",
    "SQUARE_OAUTH_REDIRECT_URI",
    "SQUARE_TOKEN_ENCRYPTION_KEY",
  ];
  partialGroup(env, "Square connect", oauthKeys, problems);
  if (present(env, "SQUARE_OAUTH_REDIRECT_URI") &&
      !isUrl(env.SQUARE_OAUTH_REDIRECT_URI!, ["https:"])) {
    problems.push("SQUARE_OAUTH_REDIRECT_URI must be a valid https:// URL in production");
  } else if (present(env, "SQUARE_OAUTH_REDIRECT_URI")) {
    // Callback alignment: only /owner/switch completes the connect.
    try {
      const redirect = new URL(env.SQUARE_OAUTH_REDIRECT_URI!.trim());
      if (redirect.pathname !== "/owner/switch" || /[?#]/.test(env.SQUARE_OAUTH_REDIRECT_URI!)) {
        problems.push("SQUARE_OAUTH_REDIRECT_URI must be exactly https://<your-domain>/owner/switch (the Owner Switch page completes the Square connect)");
      }
    } catch { /* invalid URL already reported above */ }
  }
  if (present(env, "SQUARE_TOKEN_ENCRYPTION_KEY") &&
      !isTokenEncryptionKey(env.SQUARE_TOKEN_ENCRYPTION_KEY)) {
    problems.push("SQUARE_TOKEN_ENCRYPTION_KEY must be a 32-byte key (base64 or 64-char hex)");
  }

  // --- Optional features: all-or-nothing, never half-configured ---
  partialGroup(env, "Manus Forge", ["BUILT_IN_FORGE_API_URL", "BUILT_IN_FORGE_API_KEY"], problems);
  partialGroup(env, "Twilio", ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER"], problems);
  partialGroup(env, "WhatsApp", ["WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN"], problems);
  partialGroup(env, "Meta Page", ["META_PAGE_ID", "META_PAGE_ACCESS_TOKEN"], problems);
  partialGroup(env, "Resend email", ["RESEND_API_KEY", "EMAIL_FROM"], problems);
  partialGroup(env, "Threads", ["THREADS_USER_ID", "THREADS_ACCESS_TOKEN"], problems);
  partialGroup(env, "Pinterest", ["PINTEREST_ACCESS_TOKEN", "PINTEREST_BOARD_ID"], problems);

  return problems;
}

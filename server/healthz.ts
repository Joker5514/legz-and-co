/**
 * /healthz probe logic, extracted so it is unit-testable without booting
 * the server. Liveness plus a best-effort DB ping with a hard timeout:
 * a hung DB connection must answer 503 inside the host health-check
 * window (Docker HEALTHCHECK timeout is 5s), never hang the probe.
 */
export type DbHealth = "ok" | "unconfigured" | "unreachable";

export const HEALTHZ_DB_TIMEOUT_MS = 2000;

export async function checkDbHealth(
  databaseUrl: string | undefined,
  ping: () => Promise<boolean>,
  timeoutMs: number = HEALTHZ_DB_TIMEOUT_MS,
): Promise<DbHealth> {
  if (!databaseUrl?.trim()) return "unconfigured";
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const ok = await Promise.race([
      ping(),
      new Promise<false>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
    return ok ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function healthzStatus(db: DbHealth): number {
  return db === "unreachable" ? 503 : 200;
}

/**
 * PORT parsing: production/staging must bind exactly the port the host
 * assigned (the health check and router point there) and fail loudly if
 * it is invalid or busy — silently shifting ports, as dev does, leaves
 * the host probing a dead port while the process looks "up".
 */
export function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") return 3000;
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535, got "${raw}"`);
  }
  return port;
}

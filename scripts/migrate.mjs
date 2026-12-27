#!/usr/bin/env node
/**
 * Runtime migrations for the production image entrypoint.
 *
 * Uses drizzle-orm's migrator (a runtime dependency) against the journaled
 * SQL in ./drizzle, so the image needs no drizzle-kit (a pruned
 * devDependency) and no repo checkout. Idempotent: already-applied
 * migrations are skipped, so running on every container start is safe.
 *
 * A MySQL advisory lock serializes concurrent starts (e.g. a rolling
 * deploy overlapping the old container) so two migrators never race.
 * Any failure exits non-zero and the entrypoint never starts the server
 * against an unmigrated database.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";

const url = process.env.DATABASE_URL?.trim();
if (!url) {
  if (process.env.NODE_ENV === "production") {
    console.error(
      "[migrate] DATABASE_URL is required in production; refusing to start unmigrated"
    );
    process.exit(1);
  }
  console.log(
    "[migrate] DATABASE_URL not set; skipping migrations (non-production)"
  );
  process.exit(0);
}
if (!/^mysql2?:\/\//.test(url)) {
  console.error("[migrate] DATABASE_URL must be a mysql:// connection string");
  process.exit(1);
}

const migrationsFolder = fileURLToPath(new URL("../drizzle", import.meta.url));
const journal = JSON.parse(
  readFileSync(
    new URL("../drizzle/meta/_journal.json", import.meta.url),
    "utf8"
  )
);

const conn = await mysql.createConnection(url);
try {
  const [[lockRow]] = await conn.query("SELECT GET_LOCK(?, 60) AS acquired", [
    "legz_migrations",
  ]);
  if (Number(lockRow?.acquired) !== 1) {
    throw new Error("could not acquire the migration lock within 60s");
  }
  try {
    await migrate(drizzle(conn), { migrationsFolder });
  } finally {
    await conn.query("SELECT RELEASE_LOCK(?)", ["legz_migrations"]);
  }
  console.log(
    `[migrate] database up to date (${journal.entries.length} journaled migrations)`
  );
} catch (err) {
  // Never echo the connection string (it carries credentials) into logs.
  const message = String(err?.message ?? err)
    .split(url)
    .join("[DATABASE_URL]");
  console.error(`[migrate] FAILED: ${message}`);
  process.exitCode = 1;
} finally {
  await conn.end().catch(() => {});
}

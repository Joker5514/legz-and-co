#!/usr/bin/env node
/**
 * Migration-from-empty check (H3).
 *
 * 1. Drops and recreates an empty database.
 * 2. Applies the journaled migrations in ./drizzle (the same path as
 *    "pnpm db:push" / "drizzle-kit migrate").
 * 3. Asserts every table declared in drizzle/schema.ts exists, foreign keys
 *    are present, and a second run is a no-op (idempotent).
 *
 * Usage: MIGRATION_CHECK_URL=mysql://user:pass@host:port/legz_migrate_check node scripts/check-migrations.mjs
 * The database named in the URL is DROPPED and recreated. Never point it at real data.
 */
import { readFileSync } from "node:fs";
import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";

const url = process.env.MIGRATION_CHECK_URL;
if (!url) {
  console.error("MIGRATION_CHECK_URL is required (database will be dropped and recreated)");
  process.exit(2);
}
const parsed = new URL(url);
const dbName = parsed.pathname.replace(/^\//, "");
// The database is DROPPED. Only an exact throwaway name is accepted: it must
// end in "_migrate_check" (e.g. legz_migrate_check). Substring matches such as
// "legz_production_ci" are refused.
if (!/^[a-z0-9_]+_migrate_check$/.test(dbName) || /(^|_)(prod|production|live|main)(_|$)/i.test(dbName)) {
  console.error("Refusing to drop '" + dbName + "': name must match ^[a-z0-9_]+_migrate_check$ and must not mention prod/live/main");
  process.exit(2);
}
const serverUrl = new URL(url);
serverUrl.pathname = "/";

const admin = await mysql.createConnection(serverUrl.toString());
await admin.query("DROP DATABASE IF EXISTS \x60" + dbName + "\x60");
await admin.query("CREATE DATABASE \x60" + dbName + "\x60");
await admin.end();

const schemaSrc = readFileSync(new URL("../drizzle/schema.ts", import.meta.url), "utf8");
const expected = [...schemaSrc.matchAll(/mysqlTable\("([A-Za-z0-9_]+)"/g)].map((m) => m[1]).sort();

async function run() {
  const conn = await mysql.createConnection(url);
  await migrate(drizzle(conn), { migrationsFolder: new URL("../drizzle", import.meta.url).pathname });
  await conn.end();
}
await run();
await run(); // idempotent second pass must not throw

const conn = await mysql.createConnection(url);
const [tables] = await conn.query(
  "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME <> '__drizzle_migrations'",
  [dbName]
);
const [fks] = await conn.query(
  "SELECT COUNT(*) AS n FROM information_schema.REFERENTIAL_CONSTRAINTS WHERE CONSTRAINT_SCHEMA = ?",
  [dbName]
);
const [applied] = await conn.query("SELECT COUNT(*) AS n FROM __drizzle_migrations");
await conn.end();

const actual = tables.map((r) => r.t).sort();
const missing = expected.filter((t) => !actual.includes(t));
const extra = actual.filter((t) => !expected.includes(t));
const journal = JSON.parse(readFileSync(new URL("../drizzle/meta/_journal.json", import.meta.url), "utf8"));
const fkCount = Number(fks[0].n);
// Every FOREIGN KEY the journaled SQL declares must exist (not just "some").
const migrationSql = journal.entries
  .map((e) => readFileSync(new URL("../drizzle/" + e.tag + ".sql", import.meta.url), "utf8"))
  .join("\n");
const expectedFks = (migrationSql.match(/FOREIGN KEY/g) ?? []).length;
console.log(JSON.stringify({ expectedTables: expected.length, actualTables: actual.length, foreignKeys: fkCount, expectedForeignKeys: expectedFks,
  journalEntries: journal.entries.length, appliedMigrations: Number(applied[0].n), missing, extra }));
if (missing.length || extra.length || expectedFks === 0 || fkCount !== expectedFks || Number(applied[0].n) !== journal.entries.length) {
  console.error("MIGRATION CHECK FAILED");
  process.exit(1);
}
console.log("MIGRATION CHECK PASSED");

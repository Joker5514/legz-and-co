import mysql from "mysql2/promise";
import { drizzle } from "drizzle-orm/mysql2";
import { migrate } from "drizzle-orm/mysql2/migrator";
import path from "path";

/** Drops + recreates the test database and applies the journaled migrations. */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required for the integration suite (it is never skipped)");
  const parsed = new URL(url);
  const dbName = parsed.pathname.replace(/^\//, "");
  // Dropped and rebuilt: only names ending in "_test" (e.g. legz_integration_test)
  // are accepted, so "legz_latest" or "contest_orders" can never be reset.
  if (!/^[a-z0-9_]+_test$/.test(dbName) || /(^|_)(prod|production|live|main)(_|$)/i.test(dbName)) {
    throw new Error("Refusing to reset database '" + dbName + "': name must match ^[a-z0-9_]+_test$ and must not mention prod/live/main");
  }
  const server = new URL(url);
  server.pathname = "/";
  const admin = await mysql.createConnection(server.toString());
  await admin.query("DROP DATABASE IF EXISTS \x60" + dbName + "\x60");
  await admin.query("CREATE DATABASE \x60" + dbName + "\x60");
  await admin.end();
  const conn = await mysql.createConnection(url);
  await migrate(drizzle(conn), { migrationsFolder: path.resolve(import.meta.dirname, "../../drizzle") });
  await conn.end();
}

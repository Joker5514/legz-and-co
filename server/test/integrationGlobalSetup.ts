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
  if (!/^[A-Za-z0-9_]+$/.test(dbName) || !/test/i.test(dbName)) {
    throw new Error("Refusing to reset database '" + dbName + "': name must contain 'test'");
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

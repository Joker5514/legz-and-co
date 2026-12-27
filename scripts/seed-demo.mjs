#!/usr/bin/env node
/**
 * DEMO-ONLY seed for local/staging QA screens (product, cart, Owner Simple).
 *
 * Safety rails — all must hold or the script refuses:
 *  - NODE_ENV must not be "production"
 *  - DEMO_SEED=1 must be set explicitly
 *  - DATABASE_URL database name must contain demo|test|dev|staging|local
 * Every seeded row is marked DEMO (names, SKUs, emails @example.test).
 * Idempotent: upserts by openId / SKU / setting key; safe to re-run.
 * Never run against a database that holds real orders or customers.
 */
import mysql from "mysql2/promise";

if (process.env.NODE_ENV === "production") {
  console.error("Refusing: demo seed never runs with NODE_ENV=production.");
  process.exit(1);
}
if (process.env.DEMO_SEED !== "1") {
  console.error("Refusing: set DEMO_SEED=1 to confirm this is a throwaway demo database.");
  process.exit(1);
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Refusing: DATABASE_URL is not set.");
  process.exit(1);
}
const dbName = new URL(url).pathname.replace(/^\//, "");
if (!/(demo|test|dev|staging|local)/i.test(dbName)) {
  console.error(`Refusing: database "${dbName}" does not look like a demo/test/staging database.`);
  process.exit(1);
}

const ownerOpenId = process.env.OWNER_OPEN_ID || "demo-owner";
const conn = await mysql.createConnection(url);
try {
  const upsertUser = async (openId, name, email, role) => {
    await conn.execute(
      `INSERT INTO users (openId, name, email, role, loginMethod)
       VALUES (?, ?, ?, ?, 'demo-seed')
       ON DUPLICATE KEY UPDATE name=VALUES(name), role=VALUES(role)`,
      [openId, name, email, role]
    );
    const [[row]] = await conn.execute("SELECT id FROM users WHERE openId = ?", [openId]);
    return row.id;
  };
  const ownerId = await upsertUser(ownerOpenId, "DEMO Owner", "demo-owner@example.test", "super_admin");
  await upsertUser("demo-manager", "DEMO Manager (Heather stand-in)", "demo-manager@example.test", "management_admin");
  const customerUserId = await upsertUser("demo-customer", "DEMO Customer", "demo-customer@example.test", "user");
  await conn.execute(
    `INSERT INTO customers (userId) VALUES (?) ON DUPLICATE KEY UPDATE userId=VALUES(userId)`,
    [customerUserId]
  );

  // Staging inventory (28 conew designs + 39 New Year tees) staged premium for owner approval.
  // Publish state stays "preview" and store rules unconfirmed below, so
  // checkout remains fail-closed until Heather approves catalog + rules.
  const { readFileSync } = await import("node:fs");
  const catalog = JSON.parse(readFileSync(new URL("../shared/conew-catalog.json", import.meta.url), "utf8"));
  for (const item of catalog) {
    await conn.execute(
      `INSERT INTO products (name, description, category, basePrice, imageUrl, sku, status, isCustomizable)
       VALUES (?, ?, ?, ?, ?, ?, 'active', 1)
       ON DUPLICATE KEY UPDATE name=VALUES(name), description=VALUES(description),
         category=VALUES(category), basePrice=VALUES(basePrice), imageUrl=VALUES(imageUrl), status='active'`,
      [item.name, item.description, item.category, item.basePrice, item.imageUrl, item.sku]
    );
    const [[prod]] = await conn.execute("SELECT id FROM products WHERE sku = ?", [item.sku]);
    const colors = item.colors?.length ? item.colors : [null];
    for (const size of item.sizes) for (const color of colors) {
      const vName = [color, size].filter(Boolean).join(" / ");
      const vSku = `${item.sku}-${(color ?? "STD").slice(0, 3).toUpperCase()}-${size.replace(/[^A-Z0-9]/gi, "")}`;
      await conn.execute(
        `INSERT INTO productVariants (productId, name, color, size, priceModifier, stock, sku, status)
         VALUES (?, ?, ?, ?, '0.00', 25, ?, 'active')
         ON DUPLICATE KEY UPDATE name=VALUES(name), stock=VALUES(stock), status='active'`,
        [prod.id, vName, color, size, vSku]
      );
    }
  }

  // Demo store rules: clearly fake values so checkout screens can render in QA.
  // storeRulesConfirmed stays false — publishing still requires real owner rules.
  const settings = {
    version: 1,
    contactPhone: "555-0100",
    contactEmail: "demo@example.test",
    pickup: { enabled: true, location: "DEMO pickup location (QA only)", hours: "DEMO hours" },
    delivery: { enabled: false, area: null, feeCents: null },
    shipping: { enabled: true, feeCents: 599, freeThresholdCents: 7500 },
    taxRateBps: 800,
    turnaround: "DEMO turnaround (QA only)",
    policies: { refund: "DEMO refund policy (QA only)", privacy: "DEMO privacy policy (QA only)", terms: "DEMO terms (QA only)" },
    saleBanner: { enabled: false, text: null },
    personalization: { nameAddOnFeeCents: 500 },
    ownerAlerts: { email: "demo@example.test", phone: null },
    storeRulesConfirmed: false,
    confirmedAt: null,
    confirmedByUserId: null,
  };
  await conn.execute(
    `INSERT INTO systemSettings (\`key\`, value, type) VALUES ('owner_store_settings', ?, 'json')
     ON DUPLICATE KEY UPDATE value=VALUES(value)`,
    [JSON.stringify(settings)]
  );
  await conn.execute(
    `INSERT INTO systemSettings (\`key\`, value, type) VALUES ('owner_publish_state', ?, 'json')
     ON DUPLICATE KEY UPDATE value=VALUES(value)`,
    [JSON.stringify({ version: 1, state: "preview", currentVersionId: null, versions: [], updatedAt: new Date().toISOString(), updatedByUserId: ownerId, reason: "DEMO seed (QA only)" })]
  );

  // One demo cart item so cart/checkout screens render populated in QA.
  const [[cust]] = await conn.execute("SELECT id FROM customers WHERE userId = ?", [customerUserId]);
  let [[cart]] = await conn.execute(
    "SELECT id FROM carts WHERE customerId = ? AND status = 'active' ORDER BY id LIMIT 1", [cust.id]);
  if (!cart) {
    const [ins] = await conn.execute("INSERT INTO carts (customerId, status) VALUES (?, 'active')", [cust.id]);
    cart = { id: ins.insertId };
  }
  const [[tee]] = await conn.execute("SELECT id, basePrice FROM products WHERE sku = 'LEGZ-FAITH-HOPE-LOVE'");
  const [[existing]] = await conn.execute(
    "SELECT id FROM cartItems WHERE cartId = ? AND productId = ?", [cart.id, tee.id]);
  const [[variant]] = await conn.execute(
    "SELECT id FROM productVariants WHERE sku = 'LEGZ-FAITH-HOPE-LOVE-CRE-M'");
  if (!existing) {
    await conn.execute(
      "INSERT INTO cartItems (cartId, productId, variantId, quantity, priceAtTime) VALUES (?, ?, ?, 1, ?)",
      [cart.id, tee.id, variant?.id ?? null, tee.basePrice]);
  } else if (variant) {
    await conn.execute("UPDATE cartItems SET variantId = ? WHERE id = ?", [variant.id, existing.id]);
  }

  console.log(`Demo seed complete in "${dbName}": owner=${ownerOpenId}, ${catalog.length} staging products + size/color variants, demo cart item, demo rules (unconfirmed), publish=preview.`);
} finally {
  await conn.end();
}

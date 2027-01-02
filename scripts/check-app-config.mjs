#!/usr/bin/env node
/**
 * App/PWA config validation (CI + GitLab): manifest is installable-shaped,
 * icons exist at the declared sizes, the service worker never caches /api,
 * and the Capacitor config points at the client build output.
 * Exits non-zero on the first broken invariant.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const fail = (msg) => {
  console.error("APP CONFIG CHECK FAILED: " + msg);
  process.exit(1);
};

const manifest = JSON.parse(readFileSync(path.join(root, "client/public/manifest.webmanifest"), "utf8"));
for (const key of ["name", "short_name", "start_url", "display", "icons"]) {
  if (!manifest[key]) fail(`manifest missing ${key}`);
}
if (manifest.display !== "standalone") fail("manifest display must be standalone");
const sizes = new Set(manifest.icons.map((i) => `${i.sizes}:${i.purpose}`));
for (const needed of ["192x192:any", "512x512:any", "192x192:maskable", "512x512:maskable"]) {
  if (!sizes.has(needed)) fail(`manifest missing icon ${needed}`);
}
for (const icon of manifest.icons) {
  const file = path.join(root, "client/public", icon.src.replace(/^\//, ""));
  if (!existsSync(file)) fail(`manifest icon file missing: ${icon.src}`);
  // PNG IHDR width/height at bytes 16..24.
  const buf = readFileSync(file);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const [declared] = icon.sizes.split("x").map(Number);
  if (w !== declared || h !== declared) fail(`${icon.src} is ${w}x${h}, manifest says ${icon.sizes}`);
}
const shortcutUrls = (manifest.shortcuts ?? []).map((s) => s.url);
for (const url of ["/shop", "/owner", "/owner/sell"]) {
  if (!shortcutUrls.includes(url)) fail(`manifest shortcut missing ${url}`);
}

const sw = readFileSync(path.join(root, "client/public/sw.js"), "utf8");
if (!sw.includes('startsWith("/api/")')) fail("service worker must explicitly bypass /api/");
if (/caches\.(open|match)[^;]*api/.test(sw)) fail("service worker appears to cache API responses");

const cap = readFileSync(path.join(root, "capacitor.config.ts"), "utf8");
if (!cap.includes('webDir: "dist/public"')) fail("capacitor webDir must be dist/public");
if (!/appId:\s*"[a-z0-9.]+"/.test(cap)) fail("capacitor appId missing");
if (/server:\s*{[^}]*url:/s.test(cap)) fail("capacitor server.url must not be set (bundled assets only)");

const html = readFileSync(path.join(root, "client/index.html"), "utf8");
if (!html.includes('rel="manifest"')) fail("index.html must link the manifest");
if (!html.includes("apple-touch-icon")) fail("index.html must link apple-touch-icon");

console.log(JSON.stringify({
  manifest: manifest.name,
  icons: manifest.icons.length,
  shortcuts: shortcutUrls,
  serviceWorkerApiBypass: true,
  capacitorWebDir: "dist/public",
}));
console.log("APP CONFIG CHECK PASSED");

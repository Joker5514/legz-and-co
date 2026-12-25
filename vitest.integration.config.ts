import { defineConfig } from "vitest/config";
import path from "path";

const templateRoot = path.resolve(import.meta.dirname);

/**
 * H10: integration suite against a REAL MySQL/MariaDB.
 * TEST_DATABASE_URL must name a throwaway database whose name ends in "_test"
 * (e.g. legz_integration_test; checked in server/test/integrationGlobalSetup.ts);
 * it is dropped and rebuilt from the journaled migrations.
 * The suite fails (never skips) when TEST_DATABASE_URL is missing.
 */
export default defineConfig({
  root: templateRoot,
  resolve: {
    alias: {
      "@": path.resolve(templateRoot, "client", "src"),
      "@shared": path.resolve(templateRoot, "shared"),
      "@assets": path.resolve(templateRoot, "attached_assets"),
      // Vitest 4 no longer resolves bare "server/..." imports from root.
      server: path.resolve(templateRoot, "server"),
    },
  },
  test: {
    environment: "node",
    include: ["server/**/*.integration.test.ts"],
    globalSetup: ["server/test/integrationGlobalSetup.ts"],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? "",
      NODE_ENV: "test",
      // Test-only values (not real credentials): signature key for locally signed fake events.
      SQUARE_WEBHOOK_SIGNATURE_KEY: "integration-test-signature-key",
      SQUARE_WEBHOOK_NOTIFICATION_URL: "https://legz.test/api/webhooks/square",
      SQUARE_ACCESS_TOKEN: "integration-test-not-a-token",
      SQUARE_LOCATION_ID: "",
      PAYMENTS_KILL_SWITCH: "",
      LLM_API_KEY: "",
      BUILT_IN_FORGE_API_KEY: "",
    },
  },
});

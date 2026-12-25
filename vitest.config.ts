import { defineConfig } from "vitest/config";
import path from "path";

const templateRoot = path.resolve(import.meta.dirname);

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
  // Client component tests render with react-dom/server (no DOM needed).
  esbuild: { jsx: "automatic" },
  test: {
    environment: "node",
    include: ["server/**/*.test.ts", "server/**/*.spec.ts", "client/src/**/*.test.{ts,tsx}"],
    // DB-backed suites run with "pnpm test:integration" (vitest.integration.config.ts).
    exclude: ["server/**/*.integration.test.ts", "node_modules/**"],
    // Heavy server import chains (sdk/oauth) can exceed the 10s default
    // hook timeout on loaded CI runners; assertions are unchanged.
    hookTimeout: 30000,
    testTimeout: 30000,
  },
});

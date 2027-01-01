import type { CapacitorConfig } from "@capacitor/cli";

/**
 * Legz & Co native shell (customer + owner in one app; owner tools stay
 * behind the owner login + server role checks).
 *
 * The web build is bundled from dist/public. The native build MUST be made
 * with VITE_API_BASE_URL=https://<production-host> so tRPC/login/images
 * reach the real server (see docs/APP.md). No server.url is set: the app
 * ships its own assets and talks to the API, it is not a remote wrapper.
 */
const config: CapacitorConfig = {
  appId: "com.legzandco.app",
  appName: "Legz and Co",
  webDir: "dist/public",
  backgroundColor: "#0a0908",
  server: {
    androidScheme: "https",
    // Never point this at a dev server in a release build.
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    contentInset: "automatic",
    backgroundColor: "#0a0908",
  },
  plugins: {
    // PushNotifications is intentionally not bundled yet (docs/APP.md):
    // client/src/lib/notifications.ts is the registration seam.
  },
};

export default config;

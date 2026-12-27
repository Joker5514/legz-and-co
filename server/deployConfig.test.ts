import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Deploy-lane regression guard (Dec 25, 2026 audit Highs): the Square OAuth
// redirect docs pointed at a route that does not exist, there was no host
// config, migrations could not run from the image, and CI was billing-locked
// with nothing in-repo saying so. These assertions tie the docs/config to
// the real route and entrypoint so they cannot silently drift apart again.
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");
// Built by concatenation so this guard itself does not reintroduce the
// dead path into repo-wide searches.
const DEAD_CALLBACK = "/admin/square/" + "callback";

describe("deploy config", () => {
  it("railway.json builds the Dockerfile and health-checks /healthz", () => {
    const railway = JSON.parse(read("railway.json"));
    expect(railway.build.builder).toBe("DOCKERFILE");
    expect(railway.build.dockerfilePath).toBe("Dockerfile");
    expect(railway.deploy.healthcheckPath).toBe("/healthz");
    expect(railway.deploy.numReplicas).toBe(1);
    expect(railway.deploy.restartPolicyType).toBe("ON_FAILURE");
  });

  it("Dockerfile declares every VITE_* build arg and fails closed by default", () => {
    const dockerfile = read("Dockerfile");
    for (const name of [
      "VITE_APP_ID",
      "VITE_OAUTH_PORTAL_URL",
      "VITE_FRONTEND_URL",
      "VITE_ANALYTICS_ENDPOINT",
      "VITE_ANALYTICS_WEBSITE_ID",
    ]) {
      expect(dockerfile).toContain(`ARG ${name}=`);
    }
    expect(dockerfile).toContain('ARG REQUIRE_VITE_ENV="1"');
  });

  it("image entrypoint migrates before starting the server", () => {
    const dockerfile = read("Dockerfile");
    expect(dockerfile).toContain('ENTRYPOINT ["scripts/docker-entrypoint.sh"]');
    expect(dockerfile).toContain('CMD ["node", "dist/index.js"]');
    const entrypoint = read("scripts/docker-entrypoint.sh");
    expect(entrypoint).toContain("set -eu");
    expect(entrypoint).toContain("node scripts/migrate.mjs");
    expect(entrypoint).toContain('exec "$@"');
    const migrate = read("scripts/migrate.mjs");
    expect(migrate).toContain("drizzle-orm/mysql2/migrator");
    expect(migrate).toContain("GET_LOCK");
    expect(migrate).not.toContain("DROP DATABASE");
  });

  it("dependabot covers npm, GitHub Actions, and Docker weekly", () => {
    const dependabot = read(".github/dependabot.yml");
    for (const ecosystem of ["npm", "github-actions", "docker"]) {
      expect(dependabot).toContain(`package-ecosystem: "${ecosystem}"`);
    }
    expect(dependabot).toContain('interval: "weekly"');
  });

  it("Square OAuth redirect docs point at the real /owner/switch handler", () => {
    const app = read("client/src/App.tsx");
    expect(app).toContain('path={"/owner/switch"}');
    for (const path of [
      ".env.example",
      "docs/STAGING.md",
      "docs/ENV_MATRIX.md",
    ]) {
      const text = read(path);
      expect(text, path).toContain("/owner/switch");
      expect(text, path).not.toContain(DEAD_CALLBACK);
    }
  });

  it("CI billing lock is documented as an owner action, not a pass", () => {
    for (const path of [".github/workflows/ci.yml", "docs/STAGING.md"]) {
      const text = read(path).toLowerCase();
      expect(text, path).toContain("billing");
      expect(text, path).toContain("owner");
    }
    expect(read("docs/STAGING.md")).toContain("not** a pass");
  });
});

import { describe, expect, it } from "vitest";
import { checkDbHealth, healthzStatus, parsePort } from "./healthz";

describe("checkDbHealth", () => {
  it("reports unconfigured (200) when no DATABASE_URL is set", async () => {
    const db = await checkDbHealth(undefined, async () => true);
    expect(db).toBe("unconfigured");
    expect(healthzStatus(db)).toBe(200);
  });

  it("reports ok when the ping succeeds", async () => {
    const db = await checkDbHealth("mysql://demo", async () => true);
    expect(db).toBe("ok");
    expect(healthzStatus(db)).toBe(200);
  });

  it("reports unreachable (503) when the ping fails or throws", async () => {
    expect(await checkDbHealth("mysql://demo", async () => false)).toBe("unreachable");
    expect(
      await checkDbHealth("mysql://demo", async () => {
        throw new Error("connection refused");
      }),
    ).toBe("unreachable");
    expect(healthzStatus("unreachable")).toBe(503);
  });

  it("times out a hung ping instead of hanging the probe", async () => {
    const db = await checkDbHealth(
      "mysql://demo",
      () => new Promise<boolean>(() => {}),
      20,
    );
    expect(db).toBe("unreachable");
  });
});

describe("parsePort", () => {
  it("defaults to 3000 and accepts a valid port", () => {
    expect(parsePort(undefined)).toBe(3000);
    expect(parsePort("")).toBe(3000);
    expect(parsePort("8080")).toBe(8080);
  });

  it("rejects invalid ports instead of silently shifting", () => {
    for (const bad of ["abc", "0", "-1", "65536", "30.5"]) {
      expect(() => parsePort(bad)).toThrow(/PORT/);
    }
  });
});

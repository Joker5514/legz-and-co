import { describe, expect, it } from "vitest";
import { canTilt, pointerTilts, readTiltEnv, stepToward, tiltFromPointer } from "./tilt";

const mm = (reduce: boolean, fine: boolean) => ({
  matchMedia: (q: string) => ({ matches: q.includes("reduced-motion") ? reduce : q.includes("pointer: fine") ? fine : false }),
});

describe("tilt gating", () => {
  it("tilts only with a fine pointer and no reduced motion", () => {
    expect(canTilt({ reducedMotion: false, finePointer: true })).toBe(true);
    expect(canTilt({ reducedMotion: true, finePointer: true })).toBe(false);
    expect(canTilt({ reducedMotion: false, finePointer: false })).toBe(false);
  });
  it("reads reduced motion and coarse pointers from matchMedia", () => {
    expect(canTilt(readTiltEnv(mm(true, true)))).toBe(false);
    expect(canTilt(readTiltEnv(mm(false, false)))).toBe(false);
    expect(canTilt(readTiltEnv(mm(false, true)))).toBe(true);
  });
  it("stays off without a window (SSR/tests)", () => {
    expect(canTilt(readTiltEnv(undefined))).toBe(false);
  });
  it("ignores touch pointer events", () => {
    expect(pointerTilts("touch")).toBe(false);
    expect(pointerTilts("mouse")).toBe(true);
    expect(pointerTilts("pen")).toBe(true);
  });
});

describe("tiltFromPointer", () => {
  const rect = { left: 0, top: 0, width: 200, height: 100 };
  it("is flat at the centre", () => {
    const t = tiltFromPointer(100, 50, rect, 6);
    expect(t.rx).toBeCloseTo(0);
    expect(t.ry).toBeCloseTo(0);
  });
  it("never exceeds the max angle, even outside the card", () => {
    for (const [x, y] of [[0, 0], [200, 100], [-500, 900], [900, -500]]) {
      const t = tiltFromPointer(x, y, rect, 6);
      expect(Math.abs(t.rx)).toBeLessThanOrEqual(6);
      expect(Math.abs(t.ry)).toBeLessThanOrEqual(6);
    }
  });
  it("tilts toward the pointer", () => {
    const t = tiltFromPointer(200, 0, rect, 6);
    expect(t.ry).toBe(6);
    expect(t.rx).toBe(6);
  });
});

describe("stepToward", () => {
  it("approaches without overshoot and settles exactly", () => {
    let v = 0;
    for (let i = 0; i < 200; i++) {
      v = stepToward(v, 5);
      expect(v).toBeLessThanOrEqual(5);
    }
    expect(v).toBe(5);
  });
});

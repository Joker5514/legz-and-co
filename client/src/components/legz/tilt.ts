/**
 * Pure helpers for the pointer hover tilt. Kept DOM-free so the rules
 * (no tilt under reduced motion or on coarse/touch-only pointers) are testable.
 */

export type TiltEnv = { reducedMotion: boolean; finePointer: boolean };

/** Tilt only for a fine, hover-capable pointer and only without reduced motion. */
export function canTilt(env: TiltEnv): boolean {
  return env.finePointer && !env.reducedMotion;
}

/** Reads the environment from matchMedia; with no window, tilt stays off. */
export function readTiltEnv(win: { matchMedia?: (q: string) => { matches: boolean } } | undefined = typeof window === "undefined" ? undefined : window): TiltEnv {
  if (!win?.matchMedia) return { reducedMotion: true, finePointer: false };
  return {
    reducedMotion: win.matchMedia("(prefers-reduced-motion: reduce)").matches,
    finePointer: win.matchMedia("(hover: hover) and (pointer: fine)").matches,
  };
}

/** Only mouse and pen tilt; a touch event never does, even on hybrid devices. */
export function pointerTilts(pointerType: string): boolean {
  return pointerType === "mouse" || pointerType === "pen";
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Pointer position -> rotation in degrees, clamped to ±max. Also returns the
 * pointer position as 0..1 fractions for the specular highlight.
 */
export function tiltFromPointer(x: number, y: number, rect: { left: number; top: number; width: number; height: number }, max: number) {
  const fx = rect.width > 0 ? clamp((x - rect.left) / rect.width, 0, 1) : 0.5;
  const fy = rect.height > 0 ? clamp((y - rect.top) / rect.height, 0, 1) : 0.5;
  const m = Math.abs(max);
  return { rx: clamp(-(fy - 0.5) * 2 * m, -m, m), ry: clamp((fx - 0.5) * 2 * m, -m, m), fx, fy };
}

/** One frame of an exponential (critically damped) follow: no overshoot, no bounce. */
export function stepToward(current: number, target: number, k = 0.14): number {
  const next = current + (target - current) * k;
  return Math.abs(target - next) < 0.001 ? target : next;
}

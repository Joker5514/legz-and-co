import { useEffect, useRef } from "react";
import { pointerTilts, stepToward, tiltFromPointer } from "./tilt";

/**
 * Lazy 3D layer for TeeStage: the tee floats on its own plane (translateZ)
 * inside a preserve-3d stage, tilts toward a mouse/pen pointer and catches a
 * specular highlight. Transform/opacity only; the rAF loop stops once settled.
 * TeeStage only loads this for fine pointers without reduced motion.
 */
export default function TeeStageMotion({ children, max = 12 }: { children: React.ReactNode; max?: number }) {
  const wrap = useRef<HTMLDivElement>(null);
  const spec = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = wrap.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const cur = { rx: 0, ry: 0 };
    const tgt = { rx: 0, ry: 0 };
    let raf = 0;
    const tick = () => {
      cur.rx = stepToward(cur.rx, tgt.rx, 0.12);
      cur.ry = stepToward(cur.ry, tgt.ry, 0.12);
      el.style.transform = "rotateX(" + cur.rx.toFixed(3) + "deg) rotateY(" + cur.ry.toFixed(3) + "deg)";
      raf = cur.rx === tgt.rx && cur.ry === tgt.ry ? 0 : requestAnimationFrame(tick);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
    const move = (e: PointerEvent) => {
      if (!pointerTilts(e.pointerType)) return;
      const t = tiltFromPointer(e.clientX, e.clientY, host.getBoundingClientRect(), max);
      tgt.rx = t.rx; tgt.ry = t.ry;
      if (spec.current) {
        spec.current.style.opacity = "1";
        spec.current.style.transform = "translate3d(" + ((t.fx - 0.5) * 60).toFixed(1) + "%," + ((t.fy - 0.5) * 60).toFixed(1) + "%,0)";
      }
      kick();
    };
    const leave = () => {
      tgt.rx = 0; tgt.ry = 0;
      if (spec.current) spec.current.style.opacity = "0";
      kick();
    };
    // Track the pointer over the nearest card so the tee responds before it is reached.
    const zone = (host.closest(".legz-tilt") as HTMLElement | null) ?? host;
    zone.addEventListener("pointermove", move);
    zone.addEventListener("pointerleave", leave);
    return () => {
      zone.removeEventListener("pointermove", move);
      zone.removeEventListener("pointerleave", leave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [max]);

  return (
    <>
      <div ref={wrap} className="legz-tee__plane" data-tee-motion="on">
        <div className="legz-tee__lift">{children}</div>
      </div>
      <span ref={spec} className="legz-tee__spec" aria-hidden="true" />
    </>
  );
}

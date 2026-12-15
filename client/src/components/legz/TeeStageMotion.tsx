import { useEffect, useRef } from "react";

/**
 * Pointer tilt with a specular highlight. Lazy chunk; transform/opacity only.
 * A critically-damped follow (no overshoot) keeps the motion weighty, and the
 * rAF loop stops as soon as the stage settles.
 */
export default function TeeStageMotion({ children }: { children: React.ReactNode }) {
  const wrap = useRef<HTMLDivElement>(null);
  const spec = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = wrap.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const target = { x: 0, y: 0 };
    const cur = { x: 0, y: 0 };
    let raf = 0;
    const MAX = 8; // degrees
    const tick = () => {
      // Exponential approach: ~expo-out feel, never overshoots.
      cur.x += (target.x - cur.x) * 0.12;
      cur.y += (target.y - cur.y) * 0.12;
      el.style.transform = "perspective(900px) rotateX(" + (-cur.y * MAX).toFixed(3) + "deg) rotateY(" + (cur.x * MAX).toFixed(3) + "deg)";
      if (spec.current) spec.current.style.transform = "translate3d(" + (cur.x * 30).toFixed(2) + "%," + (cur.y * 30).toFixed(2) + "%,0)";
      raf = Math.abs(target.x - cur.x) + Math.abs(target.y - cur.y) > 0.001 ? requestAnimationFrame(tick) : 0;
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(tick); };
    const move = (e: PointerEvent) => {
      const r = host.getBoundingClientRect();
      target.x = ((e.clientX - r.left) / r.width - 0.5) * 2;
      target.y = ((e.clientY - r.top) / r.height - 0.5) * 2;
      kick();
    };
    const leave = () => { target.x = 0; target.y = 0; kick(); };
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <>
      <div ref={wrap} style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", willChange: "transform" }}>
        {children}
      </div>
      <span ref={spec} className="legz-tee__spec" aria-hidden="true" />
    </>
  );
}

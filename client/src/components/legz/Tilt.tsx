import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { canTilt, pointerTilts, readTiltEnv, stepToward, tiltFromPointer } from "./tilt";

type Props = {
  /** Max rotation in degrees (kept small where money is shown). */
  max?: number;
  as?: "div" | "section" | "aside";
  className?: string;
  children: React.ReactNode;
} & React.HTMLAttributes<HTMLElement>;

/**
 * Hover tilt with a cursor-following specular highlight. Transform/opacity only,
 * critically damped (no overshoot). Off for reduced motion, coarse or touch
 * pointers and touch events; the static card is the default render.
 */
export function Tilt({ max = 5, as: Tag = "div", className, children, ...rest }: Props) {
  const ref = useRef<HTMLElement>(null);
  const spec = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !canTilt(readTiltEnv())) return;
    const cur = { rx: 0, ry: 0, lift: 0 };
    const tgt = { rx: 0, ry: 0, lift: 0 };
    let raf = 0;
    const frame = () => {
      cur.rx = stepToward(cur.rx, tgt.rx);
      cur.ry = stepToward(cur.ry, tgt.ry);
      cur.lift = stepToward(cur.lift, tgt.lift);
      el.style.transform = "perspective(1100px) rotateX(" + cur.rx.toFixed(3) + "deg) rotateY(" + cur.ry.toFixed(3) + "deg) translate3d(0," + (-cur.lift).toFixed(2) + "px,0)";
      const done = cur.rx === tgt.rx && cur.ry === tgt.ry && cur.lift === tgt.lift;
      if (done && tgt.lift === 0) el.style.transform = "";
      raf = done ? 0 : requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    const move = (e: PointerEvent) => {
      if (!pointerTilts(e.pointerType)) return;
      const t = tiltFromPointer(e.clientX, e.clientY, el.getBoundingClientRect(), max);
      tgt.rx = t.rx; tgt.ry = t.ry; tgt.lift = 3;
      if (spec.current) {
        spec.current.style.opacity = "1";
        spec.current.style.transform = "translate3d(" + ((t.fx - 0.5) * 100).toFixed(1) + "%," + ((t.fy - 0.5) * 100).toFixed(1) + "%,0)";
      }
      kick();
    };
    const leave = () => {
      tgt.rx = 0; tgt.ry = 0; tgt.lift = 0;
      if (spec.current) spec.current.style.opacity = "0";
      kick();
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerleave", leave);
    return () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", leave);
      if (raf) cancelAnimationFrame(raf);
      el.style.transform = "";
    };
  }, [max]);

  return (
    <Tag ref={ref as React.Ref<never>} className={cn("legz-tilt", className)} data-tilt-max={max} {...rest}>
      <span className="legz-tilt__glare" aria-hidden="true"><span ref={spec} className="legz-tilt__spec" /></span>
      {children}
    </Tag>
  );
}

export default Tilt;

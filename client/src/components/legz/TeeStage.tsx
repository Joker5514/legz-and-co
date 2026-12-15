import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { TeeArt } from "./TeeArt";
import { canTilt, readTiltEnv } from "./tilt";

const TeeStageMotion = lazy(() => import("./TeeStageMotion"));

type Props = {
  /** Optional product/preview image; the SVG tee is the fallback. */
  src?: string | null;
  alt?: string;
  /** Generated art is always labelled as a mockup (brief, section 6). */
  label?: React.ReactNode;
  /** Pointer tilt + specular light. Off for thumbnails and under reduced motion. */
  interactive?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
};

/**
 * Product / tee preview. Renders a static frame immediately; the motion layer
 * is a separate lazy chunk that loads only when the stage is on screen,
 * interactive, and the user hasn't asked for reduced motion.
 */
export function TeeStage({ src, alt = "", label, interactive = false, size = "md", className }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [enhance, setEnhance] = useState(false);

  useEffect(() => {
    // No motion chunk for reduced motion or coarse/touch-only pointers.
    if (!interactive || !canTilt(readTiltEnv()) || typeof IntersectionObserver === "undefined") return;
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        setEnhance(true);
        io.disconnect();
      }
    }, { rootMargin: "200px" });
    io.observe(el);
    return () => io.disconnect();
  }, [interactive]);

  const art = src ? (
    <img src={src} alt={alt} loading="lazy" decoding="async" className="legz-tee__art" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
  ) : (
    <TeeArt className="legz-tee__art" title={alt || undefined} />
  );

  return (
    <div ref={ref} className={cn("legz-tee", size === "sm" && "legz-tee--sm", size === "lg" && "legz-tee--lg", interactive && "legz-tee--3d", className)}>
      {enhance ? (
        <Suspense fallback={art}>
          <TeeStageMotion>{art}</TeeStageMotion>
        </Suspense>
      ) : (
        art
      )}
      <span className="legz-tee__floor" aria-hidden="true" />
      {label && <span className="legz-tee__lbl">{label}</span>}
    </div>
  );
}

export default TeeStage;

import { cn } from "@/lib/utils";

/**
 * Staggered section reveal (CSS only, transform + opacity, expo-out).
 * Use solid for anything holding a price, total or status: it rises without
 * fading, so the value is readable from the first frame.
 */
export function Reveal({ i = 0, solid, as: Tag = "div", className, children, ...rest }: { i?: number; solid?: boolean; as?: "div" | "section" | "aside" | "header"; className?: string; children: React.ReactNode } & React.HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={cn(solid ? "legz-reveal--solid" : "legz-reveal", className)} style={{ ["--legz-i" as string]: i }} {...rest}>
      {children}
    </Tag>
  );
}

export default Reveal;

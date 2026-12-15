import { cn } from "@/lib/utils";

/**
 * Diamond-bulleted reassurance line. Only pass facts that are true today
 * (e.g. "Square secure checkout"); policy copy awaits the owner.
 */
export function TrustBar({ items, className }: { items: React.ReactNode[]; className?: string }) {
  return (
    <ul className={cn("legz-trust", className)}>
      {items.map((it, i) => (
        <li key={i}>{it}</li>
      ))}
    </ul>
  );
}

export default TrustBar;

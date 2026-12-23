import { cn } from "@/lib/utils";

/**
 * Marks a value the owner still has to supply (price, date, policy, contact…).
 * Every use must sit next to a "// TODO(owner): ..." comment so
 * grep -rn "TODO(owner)" lists them. Never swap this for invented copy.
 */
export function Placeholder({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("legz-ph", className)} data-placeholder="owner" title="Awaiting the owner">
      <span className="sr-only">Placeholder, awaiting the owner: </span>
      {children}
    </span>
  );
}

export default Placeholder;

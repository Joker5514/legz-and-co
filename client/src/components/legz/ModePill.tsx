import { cn } from "@/lib/utils";
import { MODE_META, normalizeMode, type Mode } from "./modes";

/** Read-only mode label: shape + icon + word. */
export function ModePill({ mode, className }: { mode: Mode | string | null | undefined; className?: string }) {
  const m = normalizeMode(mode);
  const meta = MODE_META[m];
  const Icon = meta.icon;
  return (
    <span className={cn("legz-mode", "legz-mode--" + m, className)} data-mode={m} data-shape={meta.shape} title={meta.description}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" strokeWidth={2.5} />
      {meta.label}
    </span>
  );
}

export default ModePill;

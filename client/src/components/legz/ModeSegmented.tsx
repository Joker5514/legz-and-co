import { cn } from "@/lib/utils";
import { MODE_META, MODES, normalizeMode, type Mode } from "./modes";

type Props = {
  /** Current mode. Missing/unknown values show as DRAFT. */
  value: Mode | string | null | undefined;
  /** Called only from an explicit click/Enter/Space on an option. */
  onChange?: (mode: Mode) => void;
  /** Optional gate before switching to AUTO (e.g. a confirm dialog). Return false to cancel. */
  confirmAuto?: () => boolean | Promise<boolean>;
  label: string;
  disabled?: boolean;
  className?: string;
};

/**
 * OFF / DRAFT / AUTO selector. Built from toggle buttons (aria-pressed) rather
 * than a radio group, so arrow keys only move focus and can never flip a
 * channel to AUTO by accident.
 */
export function ModeSegmented({ value, onChange, confirmAuto, label, disabled, className }: Props) {
  const current = normalizeMode(value);
  const pick = async (m: Mode) => {
    if (disabled || m === current || !onChange) return;
    if (m === "auto" && confirmAuto && !(await confirmAuto())) return;
    onChange(m);
  };
  return (
    <div role="group" aria-label={label} className={cn("legz-seg", className)} data-value={current}>
      {MODES.map((m) => {
        const meta = MODE_META[m];
        const Icon = meta.icon;
        const on = m === current;
        return (
          <button
            key={m}
            type="button"
            className={cn("legz-seg__opt", "legz-seg__opt--" + m)}
            aria-pressed={on}
            data-shape={meta.shape}
            disabled={disabled}
            title={meta.description}
            onClick={() => void pick(m)}
          >
            <Icon className="h-3.5 w-3.5" aria-hidden="true" strokeWidth={2.5} />
            {meta.label}
          </button>
        );
      })}
    </div>
  );
}

export default ModeSegmented;

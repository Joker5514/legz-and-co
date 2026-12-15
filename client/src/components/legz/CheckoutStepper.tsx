import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type StepState = "done" | "on" | "pending";
export type Step = { label: string; state: StepState };

const SR: Record<StepState, string> = { done: "completed", on: "current step", pending: "not started" };

/**
 * Progress steps. Done shows a check, the current step a filled number and
 * pending steps an outlined number, plus screen-reader text for each state.
 */
export function CheckoutStepper({ steps, label = "Checkout progress", className }: { steps: Step[]; label?: string; className?: string }) {
  return (
    <ol className={cn("legz-stepper", className)} aria-label={label}>
      {steps.map((s, i) => (
        <li key={s.label} className="contents">
          {i > 0 && <span className="legz-stepper__bar" aria-hidden="true" />}
          <span className={cn("legz-stepper__step", "legz-stepper__step--" + s.state)} data-state={s.state} aria-current={s.state === "on" ? "step" : undefined}>
            <span className="legz-stepper__n" aria-hidden="true">
              {s.state === "done" ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
            </span>
            {s.label}
            <span className="sr-only">{" (" + SR[s.state] + ")"}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export default CheckoutStepper;

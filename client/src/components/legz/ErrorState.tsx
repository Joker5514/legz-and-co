import { AlertTriangle, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Shows a failed load instead of a spinner (queries use retry:false). The
 * message is the safe, shopper-facing text; raw errors stay in the console.
 */
export function ErrorState({ title = "Something went wrong", body, onRetry, retrying, className, headingLevel = 2 }: { title?: string; body?: React.ReactNode; onRetry?: () => void; retrying?: boolean; className?: string; headingLevel?: 1 | 2 }) {
  return (
    <div className={cn("legz-state legz-state--error", className)} role="alert" data-state="error">
      <span className="legz-state__icon" aria-hidden="true"><AlertTriangle className="h-6 w-6" /></span>
      {headingLevel === 1 ? <h1 className="legz-h3">{title}</h1> : <h2 className="legz-h3">{title}</h2>}
      {body && <p className="legz-muted max-w-md">{body}</p>}
      {onRetry && (
        <button type="button" className="legz-btn legz-btn--secondary legz-btn--sm" onClick={onRetry} disabled={retrying}>
          <RotateCcw className="h-4 w-4" aria-hidden="true" />
          {retrying ? "Retrying…" : "Try again"}
        </button>
      )}
    </div>
  );
}

export default ErrorState;

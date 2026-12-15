import { Inbox, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export function EmptyState({ title, body, icon: Icon = Inbox, action, className, headingLevel = 2 }: { title: string; body?: React.ReactNode; icon?: LucideIcon; action?: React.ReactNode; className?: string; headingLevel?: 1 | 2 }) {
  return (
    <div className={cn("legz-state", className)} data-state="empty">
      <span className="legz-state__icon" aria-hidden="true"><Icon className="h-6 w-6" /></span>
      {headingLevel === 1 ? <h1 className="legz-h3">{title}</h1> : <h2 className="legz-h3">{title}</h2>}
      {body && <p className="legz-muted max-w-md">{body}</p>}
      {action}
    </div>
  );
}

export default EmptyState;

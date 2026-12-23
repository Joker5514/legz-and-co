import { ShieldAlert } from "lucide-react";
import { getLoginUrl } from "@/const";

/** Sign-in gate. Never a dead-end "check your connection" for guests. */
export function AuthRequired({ title = "Sign in to continue", body }: { title?: string; body: string }) {
  return (
    <div className="legz-card">
      <div className="legz-state" data-state="auth-required" role="status">
        <span className="legz-state__icon" aria-hidden="true"><ShieldAlert className="h-6 w-6" /></span>
        <h1 className="legz-h3">{title}</h1>
        <p className="legz-muted max-w-md">{body}</p>
        <a href={getLoginUrl()} className="legz-btn legz-btn--primary">Sign in</a>
      </div>
    </div>
  );
}

export default AuthRequired;

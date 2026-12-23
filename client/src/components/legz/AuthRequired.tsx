import { ShieldAlert } from "lucide-react";
import { SignInCta } from "./SignInCta";

/** Sign-in gate. Never a dead-end "check your connection" for guests. */
export function AuthRequired({ title = "Sign in to continue", body, headingLevel = 1 }: { title?: string; body: string; headingLevel?: 1 | 2 }) {
  const Heading = headingLevel === 1 ? "h1" : "h2";
  return (
    <div className="legz-card">
      <div className="legz-state" data-state="auth-required" role="status">
        <span className="legz-state__icon" aria-hidden="true"><ShieldAlert className="h-6 w-6" /></span>
        <Heading className="legz-h3">{title}</Heading>
        <p className="legz-muted max-w-md">{body}</p>
        <SignInCta />
      </div>
    </div>
  );
}

export default AuthRequired;

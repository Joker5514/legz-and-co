import { getLoginUrl } from "@/const";
import { LOGIN_UNAVAILABLE_PATH } from "@shared/loginUrl";
import { cn } from "@/lib/utils";

/**
 * One shopper sign-in control. Uses the existing OAuth redirect from
 * getLoginUrl(). When OAuth env is missing, that helper returns
 * /?signin=unavailable and SignInUnavailableNotice explains why.
 */
export function SignInCta({ className, label = "Sign in" }: { className?: string; label?: string }) {
  const href = getLoginUrl();
  const unavailable = href === LOGIN_UNAVAILABLE_PATH || href.includes("signin=unavailable");
  return (
    <a href={href} className={cn("legz-btn legz-btn--primary", className)}>
      {unavailable ? "Sign-in unavailable" : label}
    </a>
  );
}

export default SignInCta;

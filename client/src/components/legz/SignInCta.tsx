import { getLoginUrl } from "@/const";

/** One reusable sign-in CTA (existing OAuth redirect; no login form).
 * Degrades to the /?signin=unavailable notice via getLoginUrl(). */
export function SignInCta({ label = "Sign in", className = "legz-btn legz-btn--primary" }:
  { label?: string; className?: string }) {
  return (
    <button type="button" className={className} style={{ minHeight: 44 }}
      onClick={() => { window.location.href = getLoginUrl(); }}>
      {label}
    </button>
  );
}
export default SignInCta;

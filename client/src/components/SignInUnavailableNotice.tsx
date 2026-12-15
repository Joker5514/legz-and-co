import { useState } from "react";

/**
 * H7 follow-up: getLoginUrl() sends users to "/?signin=unavailable" when this
 * build has no OAuth settings. Tell them why nothing happened.
 */
export default function SignInUnavailableNotice() {
  const [dismissed, setDismissed] = useState(false);
  const show = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("signin") === "unavailable";
  if (!show || dismissed) return null;
  return (
    <div role="status" className="w-full border-b border-amber-400/60 bg-amber-400/10 px-4 py-3 text-sm text-amber-100 flex flex-wrap items-center justify-center gap-3">
      <span>Sign-in isn't available on this version of the site yet. You can still browse.</span>
      <button type="button" className="min-h-11 rounded-md border border-amber-400/60 px-3" onClick={() => setDismissed(true)}>Dismiss</button>
    </div>
  );
}

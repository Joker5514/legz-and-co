import { buildLoginUrl, LOGIN_UNAVAILABLE_PATH } from "@shared/loginUrl";
export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Generate login URL at runtime so redirect URI reflects the current origin.
// H7: never throws; a build without OAuth env degrades to a notice instead of a blank site.
let warnedMissingAuthEnv = false;
export const getLoginUrl = (): string => {
  const url = buildLoginUrl(
    import.meta.env.VITE_OAUTH_PORTAL_URL,
    import.meta.env.VITE_APP_ID,
    window.location.origin
  );
  if (!url) {
    if (!warnedMissingAuthEnv) {
      warnedMissingAuthEnv = true;
      console.warn("[auth] VITE_OAUTH_PORTAL_URL / VITE_APP_ID missing or invalid at build time; sign-in is unavailable");
    }
    return LOGIN_UNAVAILABLE_PATH;
  }
  return url;
};

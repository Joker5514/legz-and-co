import { LOGIN_UNAVAILABLE_PATH } from "@shared/loginUrl";
import { apiUrl } from "./lib/apiBase";
export { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";

// Sign-in starts at the server login route, which mints a crypto-random,
// browser-bound OAuth state (httpOnly cookie) before redirecting to the
// portal. Building the portal URL in the browser cannot bind state to
// this browser and was a login-CSRF hole.
// H7: never throws; a build without OAuth env degrades to a notice instead of a blank site.
let warnedMissingAuthEnv = false;
export const getLoginUrl = (): string => {
  if (!import.meta.env.VITE_OAUTH_PORTAL_URL || !import.meta.env.VITE_APP_ID) {
    if (!warnedMissingAuthEnv) {
      warnedMissingAuthEnv = true;
      console.warn("[auth] VITE_OAUTH_PORTAL_URL / VITE_APP_ID missing or invalid at build time; sign-in is unavailable");
    }
    return LOGIN_UNAVAILABLE_PATH;
  }
  return apiUrl("/api/oauth/login");
};

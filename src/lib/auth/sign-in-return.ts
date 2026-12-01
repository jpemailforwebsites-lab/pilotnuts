/** Pure sign-in return helpers. No session, no storage writes. */

export const SIGN_IN_ERROR_CALLBACK = "/?signin=failed";
export const SIGN_IN_RETURN_COOKIE = "fv_signin";
export const SIGN_IN_RETURN_KEY = "fv.signin.return";
export const SIGN_IN_PROVIDER_KEY = "fv.signin.provider";
export const SIGN_IN_FAIL_LINE = "Sign-in timed out. Try again";
export const SIGNING_IN_LINE = "Signing you in…";

export function signInFailed(search: string): boolean {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.get("signin") === "failed") return true;
  const error = params.get("error");
  if (error && error !== "0") return true;
  if (params.get("error_description")) return true;
  return false;
}

export function stripSignInParams(href: string): string {
  const url = new URL(href, "https://fieldview.local");
  url.searchParams.delete("signin");
  url.searchParams.delete("error");
  url.searchParams.delete("error_description");
  const query = url.searchParams.toString();
  return `${url.pathname}${query ? `?${query}` : ""}${url.hash}`;
}

export function cookieHas(cookie: string, name: string): boolean {
  return cookie.split(";").some((part) => part.trim().startsWith(`${name}=`));
}

export function knownProvider(stored: string | null): string {
  if (stored === "grok-google" || stored === "grok-x") return stored;
  return "grok-google";
}

export function lastSignInProvider(): string {
  if (typeof window === "undefined") return "grok-google";
  try {
    return knownProvider(window.localStorage.getItem(SIGN_IN_PROVIDER_KEY));
  } catch {
    return "grok-google";
  }
}

export function clearSignInReturn(): void {
  if (typeof window === "undefined") return;
  try { window.sessionStorage.removeItem(SIGN_IN_RETURN_KEY); } catch { /* private mode */ }
  document.cookie = `${SIGN_IN_RETURN_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
}

/** A return in progress is the short-lived cookie, unless this URL is already a failure. */
export function signInBoot(search: string, cookie: string): { failed: boolean; returning: boolean } {
  const failed = signInFailed(search);
  return { failed, returning: !failed && cookieHas(cookie, SIGN_IN_RETURN_COOKIE) };
}

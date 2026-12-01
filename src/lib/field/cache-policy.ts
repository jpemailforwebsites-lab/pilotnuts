/** What the service worker is allowed to intercept. Same-origin GET only. Sign-in, API, and server functions are never cached. */
const ASSET = /\.(?:js|mjs|css|svg|png|jpe?g|webp|ico|woff2?|webmanifest)$/;
const SW_REV = "38";
const BOOT_KEY = "fv.swBoot38";

export function isSensitivePath(pathname: string): boolean {
  const path = pathname.split("?")[0] || "/";
  if (path.startsWith("/api/") || path === "/api") return true;
  if (path.startsWith("/_serverFn") || path.startsWith("/_server")) return true;
  if (path === "/login" || path.startsWith("/login/")) return true;
  if (path === "/master" || path.startsWith("/master/")) return true;
  if (path === "/auth" || path.startsWith("/auth/")) return true;
  if (path === "/sw.js") return true;
  return false;
}

export function mayCacheRequest(input: {
  method: string;
  pathname: string;
  hasAuthorization: boolean;
  destination?: string;
  mode?: string;
  hostname?: string;
}): boolean {
  if (input.method !== "GET") return false;
  if (input.hasAuthorization) return false;
  const host = (input.hostname ?? "").toLowerCase();
  if (host === "fonts.googleapis.com" || host === "fonts.gstatic.com") return false;
  const path = input.pathname.split("?")[0] || "/";
  if (isSensitivePath(path)) return false;
  if (input.mode === "navigate" || input.destination === "document") return true;
  const dest = input.destination ?? "";
  if (dest === "script" || dest === "style" || dest === "font" || dest === "image" || dest === "manifest") return true;
  if (ASSET.test(path)) return true;
  if (path === "/" || path === "/privacy") return true;
  return false;
}

/**
 * Only a real 200 is stored. Cache-Control: no-store is not a reason to skip.
 * A Set-Cookie header is stripped by the worker before put, so the shell can
 * still be stored when the signed-in document refreshes the session cookie.
 * Opaque responses (status 0) are never stored.
 */
export function mayStoreResponse(header: (name: string) => string | null, ok = true, status = 200): boolean {
  if (!ok || status !== 200) return false;
  return true;
}

let shellListening = false;

/**
 * Register /sw.js at scope "/" on every load, including the preview.
 * A stuck older worker (the one that only kept font files) is unregistered
 * first. The first time this revision takes control, reload once so that
 * controlled load fills the cache with the document, scripts, and styles.
 */
export function registerShellWorker(): void {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;
  const url = `/sw.js?v=${SW_REV}`;
  const current = navigator.serviceWorker.controller;
  if (current && current.scriptURL.includes(`v=${SW_REV}`)) {
    try { window.sessionStorage.setItem(BOOT_KEY, "1"); } catch { /* private mode */ }
  }
  if (!shellListening) {
    shellListening = true;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      const next = navigator.serviceWorker.controller;
      if (!next || !next.scriptURL.includes(`v=${SW_REV}`)) return;
      let seen = false;
      try { seen = window.sessionStorage.getItem(BOOT_KEY) === "1"; } catch { seen = false; }
      if (seen) return;
      try { window.sessionStorage.setItem(BOOT_KEY, "1"); } catch { /* private mode */ }
      window.location.reload();
    });
  }
  void navigator.serviceWorker.getRegistrations()
    .then((regs) => Promise.all(regs.filter((reg) => !reg.active || !reg.active.scriptURL.includes(`v=${SW_REV}`)).map((reg) => reg.unregister())))
    .then(() => navigator.serviceWorker.register(url, { scope: "/", updateViaCache: "none" }))
    .catch(() => undefined);
}

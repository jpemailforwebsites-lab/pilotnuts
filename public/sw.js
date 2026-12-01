/* FieldView shell cache.
   The worker that left only 3 font files did this:
   - It refused any response with Set-Cookie. Signed-in HTML always sets
     __Host-grok-auth.session_data, so the document was never stored.
   - It required response.ok. Revalidated scripts and CSS are often 304 with
     no body, so they were skipped.
   - It stored opaque Google font responses on purpose. Those three files
     were the only ones that passed.
   This worker stores same-origin status 200 bodies only. Set-Cookie is not
   copied. Cache-Control: no-store is ignored. Opaque responses are never stored.
   Production builds replace CACHE and PRECACHE (scripts/write-shell-precache.mjs). */
const CACHE = "fieldview-shell-dev";
const PRECACHE = { routes: [], assets: [] };

function skipPath(path) {
  if (path === "/api" || path.startsWith("/api/")) return true;
  if (path.startsWith("/_serverFn") || path.startsWith("/_server")) return true;
  if (path === "/login" || path.startsWith("/login/")) return true;
  if (path === "/master" || path.startsWith("/master/")) return true;
  if (path === "/auth" || path.startsWith("/auth/")) return true;
  if (path === "/sw.js") return true;
  return false;
}

function assetRequest(request, path) {
  const dest = request.destination;
  if (dest === "script" || dest === "style" || dest === "font" || dest === "image" || dest === "manifest") return true;
  return /\.(?:js|mjs|css|svg|png|jpe?g|webp|ico|woff2?|webmanifest)$/.test(path);
}

function storable(response) {
  if (!response) return false;
  if (response.type === "opaque" || response.type === "opaqueredirect") return false;
  if (response.status === 200 && (response.type === "basic" || response.type === "cors")) return true;
  return false;
}

async function putBody(cache, key, type, buf) {
  await cache.put(key, new Response(buf.slice(0), {
    status: 200,
    statusText: "OK",
    headers: { "content-type": type },
  }));
}

function network(url, ms, accept) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  const work = fetch(url, {
    method: "GET",
    credentials: "same-origin",
    cache: "reload",
    redirect: "follow",
    signal: ctrl.signal,
    headers: accept ? { accept } : undefined,
  });
  return work.finally(() => clearTimeout(timer));
}

/** Dev serves `/src/styles.css` as a script unless the request accepts CSS. Hashed `/assets/*.css` files are already CSS and must keep the precache URL. */
function styleRequest(request) {
  if (request.destination === "style") return true;
  const accept = request.headers.get("accept") || "";
  if (accept.includes("text/css")) return true;
  return /(?:^|[?&])direct(?:&|$)/.test(request.url);
}

function devCssUrl(url) {
  return url.pathname.startsWith("/src/") || /(?:^|[?&])direct(?:&|$)/.test(url.href);
}

function assetCacheKey(request) {
  return request.url;
}

async function storeResponse(cache, key, response) {
  if (!storable(response)) return false;
  const buf = await response.clone().arrayBuffer();
  if (buf.byteLength === 0) return false;
  const type = response.headers.get("content-type") || "application/octet-stream";
  await putBody(cache, key, type, buf);
  return true;
}

async function storeUrl(cache, url) {
  const absolute = new URL(url, self.location.origin).href;
  const res = await network(absolute, 8000);
  const saved = await storeResponse(cache, absolute, res);
  if (saved && new URL(absolute).pathname === "/") await storeResponse(cache, "/", res);
}

async function cachedShell(cache, request) {
  const url = new URL(request.url);
  return (
    (await cache.match(request))
    || (await cache.match(request.url))
    || (await cache.match(url.pathname + url.search))
    || (await cache.match("/"))
    || (await cache.match(self.location.origin + "/"))
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    await self.skipWaiting();
    const cache = await caches.open(CACHE);
    const routes = Array.isArray(PRECACHE.routes) ? PRECACHE.routes : [];
    const assets = Array.isArray(PRECACHE.assets) ? PRECACHE.assets : [];
    const urls = ["/", ...routes, ...assets];
    await Promise.all(urls.map(async (url) => {
      try { await storeUrl(cache, url); } catch { /* one missing file must not block the shell */ }
    }));
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
    const cache = await caches.open(CACHE);
    const saved = await cache.keys();
    await Promise.all(saved.map(async (key) => {
      try {
        const url = new URL(key.url);
        const font = url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com" || /\.woff2?$/.test(url.pathname);
        if (url.origin !== self.location.origin || font) {
          await cache.delete(key);
          return;
        }
        if (/\.css$/i.test(url.pathname)) {
          const hit = await cache.match(key);
          const type = (hit && hit.headers.get("content-type") || "").toLowerCase();
          if (type.includes("javascript") || type.includes("html")) await cache.delete(key);
        }
      } catch { await cache.delete(key); }
    }));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  if (request.headers.has("authorization")) return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  const path = url.pathname || "/";
  if (skipPath(path)) return;
  // Stylesheets are never cached. A saved copy of this file once came back as
  // the wrong body, and the browser then drew the whole app with no design.
  if (request.destination === "style" || /\.css$/i.test(path)) return;

  if (request.mode === "navigate") {
    // Network first with no short cutoff. A slow page load waits for the fresh HTML instead of
    // serving an older saved shell (a 3s cutoff kept old builds on phones with weak signal).
    // The saved shell is used only when the fetch fails (offline, or no answer in 30s).
    const freshP = network(request.url, 30000).then(async (fresh) => {
      if (storable(fresh)) {
        const buf = await fresh.clone().arrayBuffer();
        if (buf.byteLength > 0) {
          const cache = await caches.open(CACHE);
          const type = fresh.headers.get("content-type") || "text/html; charset=utf-8";
          await putBody(cache, request.url, type, buf);
          await putBody(cache, "/", type, buf);
        }
      }
      return fresh;
    });
    event.waitUntil(freshP.catch(() => null));
    event.respondWith(freshP.catch(async () => {
      const cached = await cachedShell(await caches.open(CACHE), request);
      return cached || Response.error();
    }));
    return;
  }

  if (!assetRequest(request, path)) return;

  const cachePromise = caches.open(CACHE);
  const key = assetCacheKey(request);
  const accept = styleRequest(request) && devCssUrl(url) ? "text/css,*/*;q=0.1" : "";
  const update = cachePromise.then(async (cache) => {
    try {
      const fresh = await network(request.url, 8000, accept);
      if (storable(fresh)) {
        const type = (fresh.headers.get("content-type") || "").toLowerCase();
        const cssPath = /\.css$/i.test(url.pathname);
        if (!(cssPath && (type.includes("javascript") || type.includes("html")))) await storeResponse(cache, key, fresh);
      }
      return fresh;
    } catch {
      return null;
    }
  });
  event.waitUntil(update);
  event.respondWith((async () => {
    const cache = await cachePromise;
    const cached = await cache.match(key);
    if (cached) {
      const type = (cached.headers.get("content-type") || "").toLowerCase();
      const cssPath = /\.css$/i.test(url.pathname);
      if (!(cssPath && (type.includes("javascript") || type.includes("html")))) return cached;
    }
    const fresh = await update;
    if (fresh) return fresh;
    return Response.error();
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "skip") {
    event.waitUntil(self.skipWaiting());
    return;
  }
  if (event.data !== "wipe") return;
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.map((key) => caches.delete(key)))));
});

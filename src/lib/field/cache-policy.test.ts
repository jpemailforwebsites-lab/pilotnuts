import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { mayCacheRequest, mayStoreResponse } from "./cache-policy.ts";

test("the shell cache keeps the app and skips sign-in and API answers", () => {
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/assets/app.js", hasAuthorization: false }), true);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/favicon.svg", hasAuthorization: false }), true);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/favicon.ico", hasAuthorization: false }), true);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/", hasAuthorization: false }), true);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/privacy", hasAuthorization: false, mode: "navigate" }), true);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/src/main.tsx", hasAuthorization: false, destination: "script" }), true);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/login", hasAuthorization: false, mode: "navigate" }), false);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/auth/popup", hasAuthorization: false }), false);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/api/auth/get-session", hasAuthorization: false }), false);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/api/test-sign-in", hasAuthorization: false }), false);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/api/fields", hasAuthorization: false }), false);
  assert.equal(mayCacheRequest({ method: "POST", pathname: "/assets/app.js", hasAuthorization: false }), false);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/assets/app.js", hasAuthorization: true }), false);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/_serverFn/abc", hasAuthorization: false }), false);
  assert.equal(mayCacheRequest({ method: "GET", pathname: "/fonts/a.woff2", hasAuthorization: false, hostname: "fonts.gstatic.com" }), false);
});

test("only a status 200 is stored, including when the server sent no-store", () => {
  const headers = (pairs: Record<string, string>) => (name: string) => pairs[name.toLowerCase()] ?? null;
  assert.equal(mayStoreResponse(headers({})), true);
  assert.equal(mayStoreResponse(headers({ "set-cookie": "session=1" })), true);
  assert.equal(mayStoreResponse(headers({ "cache-control": "private, max-age=0" })), true);
  assert.equal(mayStoreResponse(headers({ "cache-control": "no-store" })), true);
  assert.equal(mayStoreResponse(headers({}), false, 304), false);
  assert.equal(mayStoreResponse(headers({}), false, 0), false);
});

test("the service worker matches the cache policy", () => {
  const sw = readFileSync(new URL("../../../public/sw.js", import.meta.url), "utf8");
  assert.match(sw, /set-cookie/i);
  assert.match(sw, /authorization/);
  assert.match(sw, /\/api\//);
  assert.match(sw, /\/_serverFn/);
  assert.match(sw, /\/login/);
  assert.match(sw, /fieldview-shell-dev/);
  assert.match(sw, /PRECACHE/);
  assert.match(sw, /3000/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  assert.match(sw, /status === 200/);
  assert.match(sw, /type === "basic"/);
  assert.match(sw, /type === "opaque"/);
  assert.doesNotMatch(sw, /type === "opaque"\) return true/);
  assert.doesNotMatch(sw, /control\.includes\("no-store"\)/);
});

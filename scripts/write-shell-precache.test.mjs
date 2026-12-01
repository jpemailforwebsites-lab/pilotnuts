import assert from "node:assert/strict";
import test from "node:test";
import { shellRoutes, stampWorker } from "./write-shell-precache.mjs";

test("shell routes are the app pages, not auth or API", () => {
  const source = `
    path: '/',
    path: '/login',
    path: '/privacy',
    path: '/api/health',
    path: '/api/auth/$',
  `;
  assert.deepEqual(shellRoutes(source), ["/", "/privacy"]);
});

test("the built worker takes the sha, routes, and asset list", () => {
  const source = 'const CACHE = "fieldview-shell-dev";\nconst PRECACHE = { routes: [], assets: [] };\n';
  const next = stampWorker(source, {
    cache: "fieldview-shell-abc123",
    routes: ["/", "/privacy"],
    assets: ["/assets/app.js", "/assets/app.css"],
  });
  assert.match(next, /fieldview-shell-abc123/);
  assert.match(next, /\/assets\/app\.js/);
  assert.match(next, /\/privacy/);
  assert.doesNotMatch(next, /fieldview-shell-dev/);
});

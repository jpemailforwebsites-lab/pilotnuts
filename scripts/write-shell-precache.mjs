import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..");

/** Page routes the shell can open. Auth, API, and server functions stay out. */
export function shellRoutes(routeSource) {
  const paths = new Set();
  for (const match of String(routeSource).matchAll(/path:\s*'([^']+)'/g)) {
    const path = match[1].startsWith("/") ? match[1] : `/${match[1]}`;
    if (path.includes("$")) continue;
    if (path === "/api" || path.startsWith("/api/")) continue;
    if (path === "/login" || path.startsWith("/login/")) continue;
    if (path === "/master" || path.startsWith("/master/")) continue;
    if (path === "/auth" || path.startsWith("/auth/")) continue;
    if (path.startsWith("/_server")) continue;
    paths.add(path);
  }
  return [...paths].sort((a, b) => a.localeCompare(b));
}

export function buildSha(cwd = root) {
  try {
    const sha = execFileSync("git", ["rev-parse", "--short=12", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (/^[0-9a-f]{7,40}$/i.test(sha)) return sha;
  } catch { /* git missing */ }
  try {
    const head = readFileSync(join(cwd, ".git/HEAD"), "utf8").trim();
    const raw = head.startsWith("ref: ")
      ? readFileSync(join(cwd, ".git", head.slice(5).trim()), "utf8").trim()
      : head;
    if (/^[0-9a-f]{7,40}$/i.test(raw)) return raw.slice(0, 12);
  } catch { /* no .git */ }
  const basis = existsSync(join(cwd, "package.json"))
    ? readFileSync(join(cwd, "package.json"))
    : Buffer.from("fieldview");
  return createHash("sha1").update(basis).digest("hex").slice(0, 12);
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

/** Hashed JS and CSS the production client actually ships. */
export function shellAssets(staticDir) {
  const assets = walk(join(staticDir, "assets"))
    .filter((file) => /\.(?:js|css)$/.test(file))
    .map((file) => `/${relative(staticDir, file).split(sep).join("/")}`);
  return [...new Set(assets)].sort((a, b) => a.localeCompare(b));
}

/** One cache name per build: the commit (or package.json hash) plus the shipped asset list. A new build gets a new name, so the worker's activate step deletes the previous build's saved shell. */
export function shellCacheName(sha, assets) {
  return `fieldview-shell-${createHash("sha1").update(`${sha}\n${JSON.stringify(assets)}`).digest("hex").slice(0, 12)}`;
}

export function stampWorker(source, { cache, routes, assets }) {
  if (!source.includes('const CACHE = "fieldview-shell-dev"')) {
    throw new Error("service worker is missing the dev cache placeholder");
  }
  if (!source.includes("const PRECACHE = { routes: [], assets: [] }")) {
    throw new Error("service worker is missing the precache placeholder");
  }
  return source
    .replace('const CACHE = "fieldview-shell-dev"', `const CACHE = ${JSON.stringify(cache)}`)
    .replace(
      "const PRECACHE = { routes: [], assets: [] }",
      `const PRECACHE = ${JSON.stringify({ routes, assets })}`,
    );
}

function staticDirs() {
  return [join(root, ".vercel/output/static"), join(root, ".output/public"), join(root, "dist/client")];
}

function main() {
  const dirs = staticDirs().filter((dir) => existsSync(join(dir, "sw.js")));
  if (dirs.length === 0) {
    console.log("[shell] no built service worker, skip");
    return;
  }
  const sha = buildSha();
  const routes = shellRoutes(readFileSync(join(root, "src/routeTree.gen.ts"), "utf8"));
  for (const dir of dirs) {
    const assets = shellAssets(dir);
    const file = join(dir, "sw.js");
    const cache = shellCacheName(sha, assets);
    const next = stampWorker(readFileSync(file, "utf8"), {
      cache,
      routes,
      assets,
    });
    writeFileSync(file, next);
    console.log(`[shell] ${file} cache ${cache} routes ${routes.length} assets ${assets.length}`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();

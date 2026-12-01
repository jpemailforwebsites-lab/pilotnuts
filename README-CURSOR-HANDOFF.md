# lasa22 (FieldView) – Cursor handoff

Source: Grok Build workspace download (project id in `.project_id`). This is a downloaded copy, not a git checkout. It has not been imported into Cursor.

## Stack
TanStack Start (React 19) + Vite 8 + Nitro (Vercel preset), Tailwind 4, Better Auth, Postgres (`pg`) with a local PGLite fallback. Node v24.22.1 / npm 11.21.1 were used for the verification below.

## Verified commands (box, 2026-11-06)
- `npm ci`: OK, 423 packages. The only install script in the lockfile is `fsevents` (macOS only, optional).
- `npm run dev`: serves http://localhost:8080 (HTTP 200).
- `npm run build`: OK. Output goes to `.vercel/output`. `db:migrate` is skipped when `DATABASE_URL` is not set.
- `npm run typecheck`: FAILS with 128 TS errors that already exist in the source (for example `src/components/field/warn-sheet.tsx` and `src/lib/field/offline-ops.test.ts`).
- `npm test`: FAILS. 1 existing failing test ("nominal flow counts dead vines and skips vacant and black"). The `scripts/**` tests didn't run, because the chain stops at the first failure.

## Environment variable names (no values included)
DATABASE_URL, BETTER_AUTH_SECRET, BETTER_AUTH_URL, VITE_AUTH_ENABLED, VITE_PUBLIC_HOSTNAME, VITE_STUN_URLS,
GROK_AUTH_CLIENT_ID, GROK_AUTH_CLIENT_SECRET, GROK_AUTH_ISSUER, GROK_PROJECT_ID, GROK_GATE_ORIGIN,
GROK_CONNECTORS_URL, GROK_CONNECTOR_ACCESS_TOKEN, VITE_GROK_EXTENSIONS, NODE_ENV.
`.grok/app-env.json` holds only `{"deploy":{"database":true}}`. `scripts/with-app-env.mjs` merges its `VITE_*` keys into the environment.

## Migration limitations
- Grok-specific pieces won't work off-platform until they are replaced or reconfigured: Grok sign-in (GROK_AUTH_*), the access gate (GROK_GATE_ORIGIN), connectors, the preview host bridge and embedder origin, the Grok PWA middleware and plugins, and `startup.sh` (which assumes `/workspace`).
- The deployed database (Neon, provisioned by Grok) and its secrets are not included. You need to provide your own Postgres plus a new BETTER_AUTH_SECRET.
- User data kept in browser localStorage/IndexedDB on lasa22.grok.me is tied to that origin. It does not move to a new domain or to localhost automatically, so export it in-app (or back it up) first.
- `.github_repo` names `jpemailforwebsites-lab/jdp1133`. Nobody has checked whether that repo exists or what it contains.
- The FieldView name is a Bayer trademark, so the app needs a new name before launch.

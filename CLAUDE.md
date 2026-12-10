# VBall Tracker

Self-hosted Next.js web app for managing volleyball private runs. Syncs guest lists from Partiful, tracks payments, shows player history. Attendance is not tracked — GOING RSVPs are assumed to have attended.

## Stack

- **Next.js 14** App Router, TypeScript, Tailwind CSS + shadcn/ui
- **SQLite** via `better-sqlite3` — local persistence at `$DATA_DIR/vball.db`
- **Docker** multi-stage build (`node:22-alpine`), deployed on home server via Tailscale

## Project Structure

```
src/
  app/
    page.tsx                    # Dashboard: upcoming/past runs
    players/page.tsx            # Player history + stats table
    runs/[id]/page.tsx          # Run detail: guests, payments
    api/
      runs/route.ts             # GET upcoming+past from Partiful (filtered to vball events)
      runs/[id]/route.ts        # GET run+guests, PATCH run metadata
      runs/[id]/sync/route.ts   # POST sync guests from Partiful/Firestore
      runs/[id]/payments/       # POST upsert payment
      players/route.ts          # GET player stats
  lib/
    db.ts         # SQLite open + prepared queries + money helpers
    migrations.ts # Numbered schema migrations tracked in schema_version
    utils.ts      # cn(), fmtDate, compareStartDate, sendJson, ETRANSFER_EMAIL
  components/
    shared.tsx    # useCopied, PrevNextNav, PaidButton, AuditEntryRow, InlineEdit
```

## Environment Variables

```
PARTIFUL_REFRESH_TOKEN=   # Firebase refresh token for Partiful auth
FIREBASE_API_KEY=         # Firebase API key (AIzaSy...)
DATA_DIR=./data           # Directory for vball.db (use /data in Docker)
GOOGLE_GMAIL_CLIENT_ID=   # Google OAuth web-client ID for e-Transfer mailbox
GOOGLE_GMAIL_CLIENT_SECRET=
GOOGLE_GMAIL_REDIRECT_URI= # https://<stable-app-url>/api/gmail/callback
GMAIL_TOKEN_ENCRYPTION_KEY= # base64-encoded 32-byte AES key
GMAIL_ETRANSFER_LABEL=Vball Payments
GMAIL_SYNC_SECRET=        # secret sent by the home-server cron job
```

## Gmail e-Transfer reconciliation

The Reconcile page can import Interac receipt emails without Tangerine credentials or Plaid. In Google Cloud, enable the Gmail API and create a Web application OAuth client whose redirect URI is `${GOOGLE_GMAIL_REDIRECT_URI}`. Add the mailbox as a test user if the consent screen is in testing mode.

Create a Gmail filter that recognizes legitimate Interac e-Transfer receipt mail and applies the `Vball Payments` label (or the label in `GMAIL_ETRANSFER_LABEL`). The app requests `gmail.readonly` and only imports messages carrying that label; it never creates or edits Gmail filters. It additionally verifies that imported messages are from an `interac.ca` address and have an Interac e-Transfer subject.

After connecting Gmail on `/reconcile`, the app backfills from the earliest dated run in SQLite. Add a host cron job to import future mail every 10 minutes:

```cron
*/10 * * * * curl -fsS -X POST -H 'x-gmail-sync-secret: <GMAIL_SYNC_SECRET>' http://127.0.0.1:3000/api/gmail/sync >/dev/null
```

The cron endpoint only imports receipts; it never marks payments paid. Every payment allocation remains in the Reconcile review queue until approved.

`.env` is gitignored. See `.env.example`.

## Key Technical Details

- **Partiful API**: `https://api.partiful.com/` — POST endpoints, Bearer token auth
- **Firestore REST**: `https://firestore.googleapis.com/v1/projects/getpartiful/databases/(default)/documents`
- **Firebase token refresh**: `securetoken.googleapis.com/v1/token` with refresh token
- **Firebase project**: `getpartiful`, App ID: `1:939741910890:web:5cca435c4b26209b8a7713`
- **Kevin's Partiful userId**: `uFItaBptDMVmeXFHhw1Rhma8FOq1`
- **Test event (vball)**: `fZze0vVmmgdXh55ovvsU` ("WE (V)BALL 🏐🏐🏐")

## External Packages

- **`@keg/partiful-api`** — Partiful REST + Firestore client, auth, types. Published to Verdaccio (private npm registry on Jonas at port 4873). Imported as `@keg/partiful-api` everywhere. `transpilePackages: ['@keg/partiful-api']` in next.config.js. Source at `keving3ng/partiful-api`. To request changes, create an issue tagged `@claude`.
- **Local dev note**: `@keg/partiful-api` resolves from Verdaccio (requires Tailscale). `npx tsc --noEmit` will fail locally without VPN — this is expected. GitHub CI cannot reach Verdaccio (no Tailscale), so it swaps in `ci/partiful-api-stub` (same public signatures): lint/tests are exact, typecheck/build use the stub's Partiful types. Typecheck locally with VPN after bumping the package.

## Gotchas

- **Next.js fetch caching**: All `fetch` calls in server-side code must include `cache: 'no-store'` — Next.js 14 caches POSTs by default, causing stale Firebase tokens → 401s from Partiful.
- **Next.js static generation of API routes**: App Router statically generates API routes with no dynamic segments at build time (actually calls the handler). Any route that hits an external API or DB must have `export const dynamic = 'force-dynamic'` at the top, otherwise `next build` will call it and fail without runtime env vars.
- **DB location**: `data/vball.db` (gitignored). `DATA_DIR=./data` locally, `/data` in Docker.
- **Event filtering**: `/api/runs` requires BOTH a title match on `/vball|volley|🏐/i` AND `ownerIds` containing Kevin's Partiful userId. Title alone matches volleyball events Kevin was merely invited to, which don't belong in the app.
- **Partiful event status**: only two values observed in live data — `PUBLISHED` and `CANCELED` (one L). `/api/runs` auto-marks `CANCELED` events as `isHosting = 0`. Detection is one-way: it never flips a run back to hosting, since not-hosting is also set manually.
- **Cancelled runs = `isHosting = 0`**: there is no separate cancelled column. A run with `isHosting = 0` keeps its guest list and recorded payments but generates no new charges and is excluded from every financial query. Any new query that sums money MUST filter `(r.isHosting IS NULL OR r.isHosting = 1)` — missing it silently counts cancelled runs against player balances.
- **Split count is derived, not configured**: `POST /api/runs/[id]/sync` overwrites `runs.splitCount` with the actual GOING headcount (`sum of guest.count`, which already includes +1s). Manual edits to the split field are overwritten on the next sync.
- **Run display titles**: Any SQL query returning run titles must select both `r.title` AND `r.displayTitle`. Resolved name is `r.displayTitle ?? r.title` in JS (or `COALESCE(r.displayTitle, r.title)` in SQL). Missing `r.displayTitle` silently shows the Partiful title instead of the custom one.

## Database Schema

Tables: `players`, `runs`, `attendance`, `payments` (plus settings, audit log, Gmail tables) — defined by numbered migrations in `src/lib/migrations.ts`, which `db.ts` applies at startup via `migrate(db)`. Applied versions are recorded in `schema_version`, so each migration runs once, in its own transaction.
To change the schema, append a migration with the next version number; never edit or renumber a shipped one, and don't catch-and-ignore SQL errors. Migrations 1–3 reproduce the pre-versioning schema and tolerate DBs that already have parts of it. `src/lib/migrations.test.ts` migrates a pre-versioning snapshot (`test/fixtures/pre-migrations-snapshot.sql`) and checks it matches a fresh DB.
All prepared queries are on `queries` export from `db.ts`.

## Deploy Pipeline

**Keg is the sole deployment authority** (`keg.json` holds the build allowlist). Pushing to `main` does NOT deploy.

```bash
export WORKBENCH_TASK_ID=<ticket> KEG_AGENT=<unique-agent-name>
~/code/jonas-config/scripts/keg context
~/code/jonas-config/scripts/keg inspect
~/code/jonas-config/scripts/keg deploy      # see jonas-config/services/keg-config/README.md for build/plan/deploy flow
```

Read `~/code/jonas-config/docs/KEG-WORKBENCH-CONTRACT.md` first. Do not hand-roll `docker run` over SSH.

**Runtime (owned by Keg):**
- Port `3000`, health check `GET /`, route `https://vball.keglab.dev`
- Data: `/mnt/user/appdata/vball-tracker:/data` (SQLite `vball.db` + WAL). Cutover requires stopping the old writer, `PRAGMA wal_checkpoint(TRUNCATE)`, and a verified quiescent backup first. Never point a new empty volume at the service.
- Env: `/mnt/user/appdata/vball-tracker/.env` (secrets by name: PARTIFUL_REFRESH_TOKEN, FIREBASE_API_KEY, DATA_DIR=/data, Gmail OAuth) — managed on the host, never committed.
- `@keg/partiful-api` comes from private Verdaccio; the lockfile must resolve it for the Keg build (never commit `.npmrc`).

## Dev Commands

```bash
npm run dev                                    # Start dev server (localhost:3000)
npm run build                                  # Production build (TypeScript check)
npm run lint                                   # ESLint (baseline in eslint-suppressions.json)
npm test                                       # node:test suite in test/
npx tsx src/lib/test-partiful.ts <eventId>    # Test Partiful API
docker compose up --build                      # Build + run in Docker
```

## Testing

`npm test` runs `node --test test/*.test.mjs` (lint-rule behaviour tests) then `vitest run` (`src/**/*.test.ts`: money math, receipt parsing, schema migrations). `.github/workflows/ci.yml` runs lint, `tsc --noEmit`, tests and `next build` on every push/PR (installs `ci/partiful-api-stub` instead of the private package; no Tailscale). `npm run build` remains the deploy gate. `src/lib/test-partiful.ts` is a manual live-API probe, not a test: it never fails (exit 0) and is excluded from the Docker image. When adding tests:

- Test behaviour through public interfaces (API routes, exported `db.ts` queries/functions), not internals or mocks of them.
- One test per behaviour or branch; prefer table-driven cases over copy-pasted tests.
- No tests for trivial getters, constants, framework/library behaviour (Next.js, SQLite, shadcn), or snapshots nobody reads.
- Regression tests name their bug (ticket id or one-line description) in the test name.
- A new test must fail without the change it guards — check it before committing.
- Highest-value targets: money math (balances, splits, `isHosting` exclusion), event filtering, Gmail receipt verification.
- When adding more than a handful of tests, or the suite gets slower, review its size and cut duplicates in the same change.

## Run-the-app proof

`npm run proof` builds the app, starts `next start` with a throwaway `DATA_DIR` and fake Partiful (`scripts/proof/fake-partiful.cjs` preloaded via `NODE_OPTIONS`, data in `scripts/proof/fixtures.json`, dates relative to now), seeds costs and payments through the real API routes, screenshots every page with headless Chromium into `proof-output/` (gitignored), and writes `readyz.json` + `summary.md`. It exits non-zero if `/readyz` isn't 200 or a page fails/throws. `--no-build` reuses `.next`; `--keep-data` keeps the temp DB. Chromium comes from `$PROOF_CHROMIUM`, `/usr/bin/chromium`, or `npx playwright-core install chromium`. `scripts/proof/proof-workflow.yml` runs it on PRs touching `src/` and uploads the `app-proof` artifact once copied to `.github/workflows/proof.yml` (needs a token with `workflow` scope; not yet installed). Page-by-page feature map: `docs/FEATURE-MAP.md` — update it when adding a page, and add the page to `PAGES` in `scripts/proof/run-proof.mjs`.

## Linting

`npm run lint` (`eslint .`, flat config in `eslint.config.mjs`). House rules live in `eslint/guided-rules.mjs` as `guided/*` and every message ends with "Fix: ...": no `any`, no `!` non-null assertions, no `@ts-ignore`/`@ts-nocheck`, typed exports, no empty blocks, catch blocks must log/use/rethrow the error, no magic numbers (name a `const`), max nesting depth 2, and every `eslint-disable` needs `-- <reason> (<TICKET-ID>)`.

Pre-existing violations are baselined in `eslint-suppressions.json` (ESLint bulk suppressions). Never re-run `--suppress-all` to hide new violations; after fixing baselined ones run `npx eslint . --prune-suppressions`. `next build` skips lint (`eslint.ignoreDuringBuilds`) because the baseline only applies via the CLI.

## Coding Conventions

- API routes: Next.js App Router format, `NextResponse.json()`
- All pages are `'use client'` (data fetched from API routes)
- shadcn/ui components live in `src/components/ui/`
- Tailwind v3 + shadcn v4 (CSS variables via oklch)
- No `"type": "module"` in package.json (better-sqlite3 requires CJS)
- `next.config.js` uses `experimental.serverComponentsExternalPackages` for better-sqlite3 (Next.js 14 syntax)
- Named constants: `DEFAULT_SPLIT_COUNT` exported from `db.ts` (default split = 12); `ETRANSFER_EMAIL` exported from `utils.ts`. Use these instead of hardcoding.
- Balance lookup: use `priorBalances(eventId)` from `db.ts` (one query, returns a Map) inside loops, never a per-user query (N+1).
- Charging: reuse `chargeGoingGuests` / `autoMarkPaid` / `hasHappened` from `db.ts` instead of re-writing the owed/host/credit logic in a route.

# Legz & Co — Staging Runbook

Matches the gates in the owner handoff packet. **Nothing here authorizes a
deploy, purchase, or live credential use — Randy's word gates each step.**
Secrets go in the host's env settings only, never chat/repo/screenshots.

## Shape

- One Node 22 process (`Dockerfile` in repo root) serving API + built client.
  `railway.json` is the Railway config-as-code: Dockerfile builder,
  `/healthz` health check, restart on failure, 1 replica. The file existing
  authorizes nothing — creating a Railway project/service or deploying is
  still Randy's gated spend decision.
- MySQL 8 / MariaDB 10.6+ database, separate for staging and production.
- Health probe: `GET /healthz` → `200 {ok:true,db:"ok"}`; `503` when the DB
  is configured but unreachable. Point the host health check here
  (`railway.json` already does).
- Build-time vars (baked into client): `VITE_APP_ID`, `VITE_OAUTH_PORTAL_URL`,
  `VITE_FRONTEND_URL` (optional analytics pair `VITE_ANALYTICS_ENDPOINT` /
  `VITE_ANALYTICS_WEBSITE_ID`) — declared as `ARG`s in the Dockerfile. On
  Railway, service variables with those names are passed as build args
  automatically, so set them (plus `REQUIRE_VITE_ENV=1`, never blank) as
  service variables BEFORE the first build; changing a `VITE_*` value needs
  a rebuild/redeploy, a restart keeps the old bundle. The Dockerfile
  defaults `REQUIRE_VITE_ENV=1`, so a build missing the sign-in vars fails
  instead of shipping broken sign-in.
- The runtime image runs as the unprivileged `node` user and binds exactly
  `PORT` (no dev-style port shifting outside development). Migrations run
  from the image entrypoint on every container start
  (`scripts/docker-entrypoint.sh` → `scripts/migrate.mjs`, drizzle-orm
  migrator over the journaled `drizzle/` SQL, serialized by a MySQL
  advisory lock, idempotent): a failed migration exits the container
  before the server starts, so the app never serves against a stale
  schema. No repo checkout or `drizzle-kit` needed at deploy time. Take a
  DB backup before deploying an image that carries new migrations. The
  demo seed still runs from a repo checkout only (it refuses
  `NODE_ENV=production` by design).
- Runtime vars: see `docs/ENV_MATRIX.md`. Production boot fails closed with
  plain-English errors naming missing keys (never values).

## Staging bring-up (in order, each step gated)

1. Provision staging DB + host (Randy spend decision). TLS on the staging
   hostname before any credential is entered.
2. Set staging env: `NODE_ENV=production`, `DATABASE_URL`, fresh
   `JWT_SECRET` (`openssl rand -base64 48`, staging-only), Manus OAuth trio,
   `OWNER_OPEN_ID`, `PUBLIC_BASE_URL=https://<staging-host>`,
   `PAYMENT_MODE=demo` first (no Square values yet). Include the build-time
   `VITE_APP_ID`, `VITE_OAUTH_PORTAL_URL`, `VITE_FRONTEND_URL` and
   `REQUIRE_VITE_ENV=1` here — on Railway they double as Docker build args,
   and the first build bakes whatever exists at that moment.
3. Build + deploy image (on Railway: connect the repo, `railway.json`
   selects the Dockerfile; the `VITE_*` service variables from step 2 must
   already exist so they are baked in). The entrypoint migrates the
   staging DB on boot — check the deploy log for
   `[migrate] database up to date`, then confirm `/healthz` green and the
   demo storefront loads.
4. From a repo checkout, run `pnpm db:check` (needs its own throwaway
   `MIGRATION_CHECK_URL` database) to prove migrations-from-empty still
   match the schema. This is a verification step, not the deploy path.
5. Optional QA data, from a repo checkout with `NODE_ENV` unset/development:
   `DEMO_SEED=1 pnpm seed:demo` — refuses production and non-demo database
   names; every row is marked DEMO. Never seed production.
6. Square sandbox: create the Square developer app (sandbox first), set the
   complete sandbox Square set + OAuth trio + `SQUARE_TOKEN_ENCRYPTION_KEY`
   (`openssl rand -base64 32`), `PAYMENT_MODE=square`,
   `SQUARE_ENVIRONMENT=sandbox`. Redirect URI
   `https://<staging-host>/owner/switch` (exact match in the Square app
   settings and `SQUARE_OAUTH_REDIRECT_URI` — the Owner Switch page reads
   `?code&state` and completes the connect; there is no admin callback
   route), webhook
   `https://<staging-host>/api/webhooks/square`
   (payment.created / payment.updated / refund.updated).
7. Run the 13-step sandbox E2E (handoff packet §4): connect, import preview/
   apply, publish preview, test order, webhook paid, refund, kill switch,
   dead-letter replay. All must pass before production credentials exist.
8. Heather confirms store rules + catalog on staging; founder photo/bio
   approved. Only then repeat 1–7 for production with production Square
   credentials, real domain/DNS, and a real test order + refund before the
   old conew/Square site is retired.

## Backup / restore

- Nightly logical backup of the production DB (host snapshot or
  `mysqldump --single-transaction`), retained ≥14 days, stored off-host.
- Before deploying an image with new migrations: take a fresh backup
  (the entrypoint applies them automatically on boot); migrations are
  journaled (`drizzle/0000`–`0004`+) and `pnpm db:check` verifies
  table/FK parity.
- Restore drill on staging quarterly: restore latest backup into a scratch
  DB, boot staging against it, `/healthz` green, spot-check orders/settings.
- `SQUARE_TOKEN_ENCRYPTION_KEY` is part of the backup set (vault, not DB):
  losing it orphans stored Square OAuth tokens and forces reconnect.
- Rollback: redeploy previous image tag; DB rollback = restore pre-migration
  backup. Storefront rollback (pause/rollback publish state) is in Owner
  Simple and needs no deploy. Old conew site stays as signpost until the
  production test order + refund pass.

## CI billing (owner action)

Dec 25, 2026 audit: GitHub Actions runs were dying before any step with
"account is locked due to a billing issue". That is a billing /
spending-limit lock on the repo owner's GitHub account — no code change
fixes it, and only the account owner (Randy) can clear it in GitHub
Settings > Billing (payment method / spending limit), then re-run CI.

Until a run actually executes its steps:

- A red or never-started CI check is **not** a pass and not a code verdict.
  Never merge claiming "CI green".
- Gate merges on the local run instead — `pnpm check && pnpm test &&
pnpm build` (plus `pnpm db:check` / `pnpm test:integration` when a
  throwaway MySQL is available) — and record the actual result in the PR.
- Dependabot (`.github/dependabot.yml`, weekly grouped npm / Actions /
  Docker updates) keeps opening PRs regardless; they wait for the same
  gate. Nothing auto-merges.

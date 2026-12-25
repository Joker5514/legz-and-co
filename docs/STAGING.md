# Legz & Co — Staging Runbook

Matches the gates in the owner handoff packet. **Nothing here authorizes a
deploy, purchase, or live credential use — Randy's word gates each step.**
Secrets go in the host's env settings only, never chat/repo/screenshots.

## Shape

- One Node 22 process (`Dockerfile` in repo root) serving API + built client.
- MySQL 8 / MariaDB 10.6+ database, separate for staging and production.
- Health probe: `GET /healthz` → `200 {ok:true,db:"ok"}`; `503` when the DB
  is configured but unreachable. Point the host health check here.
- Build-time vars (baked into client): `VITE_APP_ID`, `VITE_OAUTH_PORTAL_URL`,
  `VITE_FRONTEND_URL` (optional analytics pair `VITE_ANALYTICS_ENDPOINT` /
  `VITE_ANALYTICS_WEBSITE_ID`) — pass as Docker build args; set
  `REQUIRE_VITE_ENV=1` so a build missing them fails instead of shipping
  a broken sign-in.
- The runtime image runs as the unprivileged `node` user and binds exactly
  `PORT` (no dev-style port shifting outside development). Migrations and
  the demo seed run from a repo checkout/CI against the staging DB, not
  inside the runtime image: `drizzle-kit` is a devDependency (pruned from
  the image) and the seed refuses `NODE_ENV=production` by design.
- Runtime vars: see `docs/ENV_MATRIX.md`. Production boot fails closed with
  plain-English errors naming missing keys (never values).

## Staging bring-up (in order, each step gated)

1. Provision staging DB + host (Randy spend decision). TLS on the staging
   hostname before any credential is entered.
2. Set staging env: `NODE_ENV=production`, `DATABASE_URL`, fresh
   `JWT_SECRET` (`openssl rand -base64 48`, staging-only), Manus OAuth trio,
   `OWNER_OPEN_ID`, `PUBLIC_BASE_URL=https://<staging-host>`,
   `PAYMENT_MODE=demo` first (no Square values yet).
3. Build + deploy image; confirm `/healthz` green and demo storefront loads.
4. Run migrations against staging DB from a repo checkout (`pnpm db:migrate`
   with staging `DATABASE_URL`), then `pnpm db:check` (needs its own
   throwaway `MIGRATION_CHECK_URL` database).
5. Optional QA data, from a repo checkout with `NODE_ENV` unset/development:
   `DEMO_SEED=1 pnpm seed:demo` — refuses production and non-demo database
   names; every row is marked DEMO. Never seed production.
6. Square sandbox: create the Square developer app (sandbox first), set the
   complete sandbox Square set + OAuth trio + `SQUARE_TOKEN_ENCRYPTION_KEY`
   (`openssl rand -base64 32`), `PAYMENT_MODE=square`,
   `SQUARE_ENVIRONMENT=sandbox`. Redirect URI
   `https://<staging-host>/admin/square/callback`, webhook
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
- Before every migration: take a fresh backup; migrations are journaled
  (`drizzle/0000`–`0003`+) and `pnpm db:check` verifies table/FK parity.
- Restore drill on staging quarterly: restore latest backup into a scratch
  DB, boot staging against it, `/healthz` green, spot-check orders/settings.
- `SQUARE_TOKEN_ENCRYPTION_KEY` is part of the backup set (vault, not DB):
  losing it orphans stored Square OAuth tokens and forces reconnect.
- Rollback: redeploy previous image tag; DB rollback = restore pre-migration
  backup. Storefront rollback (pause/rollback publish state) is in Owner
  Simple and needs no deploy. Old conew site stays as signpost until the
  production test order + refund pass.

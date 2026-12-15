# Database and migrations

Fixes audit finding H3 (migrations not reproducible) and M5 (no foreign keys).

## One baseline

`drizzle/0000_baseline.sql` is generated from `drizzle/schema.ts` by drizzle-kit and is the only journaled
migration (`drizzle/meta/_journal.json`). It builds all 42 tables (the 40 from the audit plus `refunds` and
`heldWebhookEvents`) with 38 foreign keys, from an empty database.

The old hand-applied files (duplicate `0000_*`, `0001`, `0002`-`0004`) are kept for history in
`drizzle/legacy/`. Do not apply them.

## Commands

| Command | What it does |
| --- | --- |
| `pnpm db:migrate` / `pnpm db:push` | Apply journaled migrations (`drizzle-kit migrate`). Safe to re-run. |
| `pnpm db:generate` | After editing `drizzle/schema.ts`, generate the next migration. Commit it. |
| `pnpm db:check` | Drop + recreate the database in `MIGRATION_CHECK_URL`, migrate from empty twice, assert every schema table exists and FKs are present. |
| `pnpm db:drift` | Fails if `schema.ts` has changes with no committed migration. |
| `pnpm test:integration` | Money-path tests against a real MySQL/MariaDB at `TEST_DATABASE_URL` (database name must contain `test`; it is reset). |

## Existing databases

No production database was found during the audit (no deployments). If a database was built from the
legacy files, do not run the baseline against it: export the data, create a fresh database with
`pnpm db:migrate`, and re-import. TODO(owner): confirm no live database exists before the first deploy.

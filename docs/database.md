# Database and migrations

Fixes audit finding H3 (migrations not reproducible) and M5 (no foreign keys).

## Journaled migrations

Five migrations are journaled in `drizzle/meta/_journal.json`, generated from `drizzle/schema.ts`
by drizzle-kit, and build all 46 tables with 39 foreign keys from an empty database
(0000–0003 proven Dec 24, 2026 against MariaDB 11.4.5: migrate-from-empty twice, 45/45 tables,
39/39 FKs, 4/4 applied; 0004 adds `blogPosts`):

| Migration | Contents |
| --- | --- |
| `drizzle/0000_baseline.sql` | Baseline schema (42 tables incl. `refunds` and `heldWebhookEvents`) |
| `drizzle/0001_owner_simple_catalog.sql` | Owner Simple Mode catalog/settings/publish |
| `drizzle/0002_square_connect_import.sql` | Square OAuth connect + catalog import |
| `drizzle/0003_backend_integration.sql` | Backend integration (settings-driven checkout, tracking, contact) |
| `drizzle/0004_blog_module.sql` | Blog module posts (`blogPosts`) |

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

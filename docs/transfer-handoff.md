# Legz and Co — Transfer / Handoff Guide

Yes: this system is portable to a different account, owner/operator, hosting
provider, or AI coding agent. Nothing in the commerce, Square, customer-service,
inbox, phone, social, or command-center code depends on Muse/Medusa to run.
It is a standard React + Vite + Express + tRPC + MySQL/Drizzle app in this
GitHub repository.

## What transfers

1. **Code** — this repo (`Joker5514/vibe`, branch `legz-and-co-website`,
   PR #2). Transfer the GitHub repo, fork it, or clone it into the new
   account. Merge to `main` only on the owner's word.
2. **Brand assets** — `client/public/legz-co-logo-dark.webp` and
   `client/public/legz-co-logo-light.webp`, brand config in `shared/brand.ts`.
3. **Database** — MySQL. On the new host, create an **empty** database and
   run `pnpm db:migrate` first (one journaled baseline that creates every
   table; see `docs/database.md`). Then export only the **data** from the
   old database with column names (`mysqldump --no-create-info --complete-insert`;
   the baseline's column order differs from the legacy tables) and import it
   into the new one. Before importing, check for duplicate customers
   (`SELECT userId, COUNT(*) FROM customers GROUP BY userId HAVING COUNT(*) > 1`):
   the baseline makes `customers.userId` unique, so duplicates and the rows
   that reference them must be merged first. Never run the baseline against a database that already has the
   legacy tables. Customer/order/review data moves with the dump —
   handle it as private business data.
4. **Configuration** — copy `.env.example` to the new host's environment
   settings and fill in real values there. Never commit real secrets.
   Key groups: Square (`SQUARE_*`, `PAYMENT_MODE`), Twilio/phone,
   Meta/social tokens, LLM key (optional), auth/session secrets.
   See `docs/ai-operations.md` for the full plug-in checklist.
5. **External accounts stay with whoever owns them** — Square, Twilio,
   Facebook/Instagram, X, TikTok, Threads, Pinterest, domain/DNS, and the
   hosting account each have their own ownership/transfer process. The app
   only needs fresh tokens/keys from the new owner dropped into env;
   every integration slot is left open and defaults to DRAFT/off.
6. **Docs for the next AI/operator** — `docs/legz-and-co.md` (what was built
   and fixed), `docs/ai-operations.md` (AI customer service, inbox, phone,
   social, command center, modes, costs), this file.

## Handing it to a different AI

Give the new AI: (1) repo access, (2) this file + the two docs above,
(3) the rule set: server-side pricing only, ownership checks on every
mutation, admin-only refunds, verified webhooks only, draft-approve by
default, Square kill switch, receipts for every outbound action, no
posting/calling/charging without owner approval. Any competent coding
agent can continue from the branch; tests (`npx vitest run`), typecheck
(`npx tsc --noEmit`), and build (`npm run build`) must stay green.

## Known lock-in to replace eventually (not blockers)

- Manus OAuth / Forge storage / Forge LLM in the original scaffold —
  customer login and uploads should move to a provider the owner controls
  before public launch. The AI customer-service brain works with a generic
  LLM key or its built-in knowledge base.
- Hosting is not chosen yet; any Node host + MySQL works.

## Safety defaults that must survive transfer

- Everything outbound starts in DRAFT; AUTO is per-channel opt-in.
- Square demo mode + kill switch: no charge without live credentials
  and the kill switch off.
- Human handoff on complaints/refunds/legal/discounts/low confidence.
- Opt-out (STOP) honored before any send; receipts log for all outbound.

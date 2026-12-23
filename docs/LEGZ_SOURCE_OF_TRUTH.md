# Legz and Co — Source of Truth

> **Read this first.** Every AI, swarm lane, and human working on Legz and Co
> starts here. If another doc, chat, prompt, or memory conflicts with this
> file, this file wins until Randy changes it — and the change lands in this
> file in the same PR as the work it describes.

- **Owner of the plan:** Randy Jordan (tech/admin). **Shop owner:** Heather.
- **Created:** Dec 23, 2026, at Randy's direction, verbatim:
  > "get us a source of truth put that into GitHub for the implemented plan
  > for the thing in the first place. And add that on to GitHub so there's
  > no drift from the AIs."
- **Base verified at creation:** `origin/main` =
  `4599ed4fba44e6a98386dfc6af2d31b7c4a10cd7` (merge of PR #7), checked
  Dec 23, 2026 ~17:14 UTC.
- **No secrets in this repo. Ever.** No keys, tokens, passwords, license
  keys, or live credentials in code, docs, issues, or PR text.

---

## 1. Goal

Heather already has a Square / Conew site. **Replace it with Randy's site**
(this repo) so switching and day-to-day control are very simple for her.

- **Square stays the money/payout rail first.** Payments, payouts, and
  refunds run through Square. Do not invent a second money rail.
- **Owner Simple Mode is Heather's whole interface:** the few controls she
  needs (products, prices, orders, publish, shop settings) in plain
  language, nothing technical.
- **Tech/Admin is Randy-only.** Configuration, integrations, kill switches,
  credentials, and anything that can break money or the storefront stay
  behind Randy's admin access.
- The switch from Conew must be a simple cutover, not a re-platforming
  project for Heather.

## 2. Architecture: modular core first, plugins replaceable

### 2.1 Core store (must run with every plugin off)

The core is the product. It must work end-to-end with all plugins disabled:

1. Storefront (home, catalog, product pages)
2. Catalog (products, variants, personalization fields)
3. Cart
4. Square checkout (hosted payment links)
5. Orders (creation, status, refunds, tracking)
6. Owner Simple Mode (Heather's controls)

If a feature is not in that list, it is a plugin. **Core never hard-depends
on a plugin vendor.** No vendor SDK calls wired into core paths; plugins sit
behind replaceable adapters.

### 2.2 Plugin rules

Every plugin adapter has exactly three states:

| State | Meaning |
|---|---|
| `OFF` | Disabled. Core behaves as if the plugin does not exist. |
| `DRAFT` | Plugin produces drafts/suggestions only. A human approves before anything reaches a customer or goes public. |
| `AUTO` | Plugin acts on its own, within its guardrails. Earned only after `DRAFT` proves out. |

New plugins start `OFF`, graduate to `DRAFT`, and reach `AUTO` only on
Randy's explicit word. Turning a plugin `OFF` must never break checkout,
orders, or Owner Simple Mode.

### 2.3 Planned plugins

**AI call center**
- Retell, on a Twilio-owned number (the number is ours, not the vendor's,
  so the vendor is replaceable).
- Fallback chain: shop cell → voicemail → SMS. A caller always reaches a
  human path or a recorded message; never a dead end.
- **Never take card details by voice.** Payment always goes through Square
  checkout links.

**Customer service**
- Crisp if SMS is mandatory; Tidio is the lean default otherwise.
- `DRAFT` before `AUTO`: suggested replies first, autonomous replies only
  after proof.
- Human handoff is mandatory for money (refunds, charges, disputes) and
  complaints. The bot never argues, never promises refunds.

**Sourcing / suppliers**
- Jiffy for blanks/DTF; S&S / SanMar as trade suppliers.
- COGS truth: real blank + print + shipping cost per product, so margins
  shown to Heather are real numbers, not estimates dressed as facts.

**Outreach / social / ads**
- Zernio with draft approval (nothing posts without a human OK in `DRAFT`).
- Buffer / Meta native tools are the fallback if Zernio doesn't fit.

**Text-bar shirt design**
- Customer types a prompt in a text bar; the design is generated for them.
- Ideogram is primary for slogan/text designs and transparent PNG output.
- Recraft is the vector fallback.
- Spelling QA on generated text before it can be ordered (AI text is wrong
  often enough that this is a hard gate, not a nicety).
- Output is a transparent print file, saved to the product/cart with the
  customer's personalization preserved — regenerating or editing a design
  must not wipe name/personalization fields.

## 3. Mosaic boundary

- `mosaicbuilder.com` / Mosaic Builder (WordPress) is **only** a
  marketing / blog / landing front door. It is **never** the commerce core:
  no cart, no checkout, no orders, no customer data of record there.
- Randy owns a Pro Creator license; renewal Nov 4, 2027, $149. The license
  key itself never goes in this repo.
- Anything Mosaic links to for buying points at this storefront.

## 4. Feature rules

- **Top-selling site ideas only if they help a small custom-shirt shop sell
  or cut customer-service load.** "Big stores have it" is not a reason.
- **Known customer-service issues get a fix, or the feature is removed /
  gated.** Do not ship a feature that generates support tickets Heather has
  to absorb.
- **No fake data.** No mock analytics, placeholder policies, invented
  reviews, or demo numbers presented as real. Demo/mock surfaces are gated
  off in production or clearly labeled demo — never silently real-looking.
- Required storefront behaviors:
  - Personalization / name capture on products that offer it (required
    fields actually required, captured into the order).
  - Fulfillment and turnaround stated clearly **before** payment.
  - Contact form requires phone or email (a message Heather can't answer
    is worse than no form).
  - Search, filter, and sort on the catalog.
  - Size guide.
  - Order tracking for customers.
  - Helpful 404 (search + popular products, not a dead end).
  - Sign-in call-to-action where it helps; error toasts that say what
    happened and what to do next.

## 5. Money rules (non-negotiable)

- **Server-side pricing, integer cents.** The client never sets a price;
  all money math is integer cents on the server.
- **A verified Square webhook is the sole "paid" marker.** Redirects,
  return URLs, and client claims never mark an order paid.
- **Idempotent order state and refunds.** Replayed webhooks and retried
  requests cannot double-charge, double-refund, or corrupt state.
- **Payment links are deactivated** when no longer valid (paid, expired,
  superseded) so stale links can't be paid twice.
- **Dead-letter + reconciliation:** failed/unmatched webhook events land in
  a dead-letter path that gets reconciled against Square, not dropped.
- **Fail closed:** missing/invalid env, unconfigured Square, or a tripped
  kill switch stops selling rather than selling broken. Publish is gated
  the same way.
- **Owner settings are real:** tax, shipping, pickup, and delivery settings
  Heather controls in Owner Simple Mode are wired into checkout at
  integration time — no settings screen that changes nothing.
- **Test order + test refund before live.** No live money until a full
  sandbox/test purchase and refund have been proven end-to-end.

## 6. Current state — verified vs unverified

Honesty rule: "local" means code exists on a branch/machine; it does not
mean merged, deployed, or working against real services.

### Verified (Dec 23, 2026, ~17:14 UTC)

- `origin/main` = `4599ed4` (PR #7 merge: UI owner ops; PR #6 UI money
  path merged before it). This is the base this document was written on.
- **PR #10** (`fix/legz-backend-hardening-dec23`, head `bd3e210`) — Square
  money-path hardening + mock-router gating — is **open and mergeable, but
  its checks were failing at last check** (`verify` and Kilo Code Review
  failed, Dec 23 ~17:14 UTC). It is not merged; do not describe its
  hardening as live on `main` until it is.
- Conew teardown findings (Dec 23): the live Conew site loads over HTTPS
  but checkout resets selections, the paid name-addition has no name field,
  only $15 local delivery is offered, the order form has no contact field,
  and the sale banner mismatches the shop. That is the bar this storefront
  must clear, and the personalization/contact rules in §4 come from it.

### Local only (not on `main`, not deployed)

- **Lane C** (`923a54c`): owner catalog / settings / publish / summary.
- **Lane D** (`c37c4b8`): Square OAuth / import.
- **Migration `0001` collision** between lanes must be resolved at
  integration; neither lane's migration numbering is final.
- **Checkout settings wiring is pending integration:** owner tax/shipping/
  pickup/delivery settings (§5) are not yet wired into checkout.

### Unverified (do not claim otherwise)

- Database in any deployed environment.
- Square sandbox end-to-end (checkout → webhook → paid → refund).
- Any deploy, and the production domain/DNS cutover from Conew.
- Heather's own rules/preferences for Owner Simple Mode (what she wants
  visible, wording, policies) — confirm with her, don't assume.
- Test order and test refund (§5 gate before live money).

## 7. Decision log

| Date | Decision |
|---|---|
| Dec 12, 2026 | Rebrand to Legz and Co; payments moved to Square (demo mode until credentials set). See `docs/legz-and-co.md`. |
| Dec 16, 2026 | Swarm audit: NO-SHIP for live money, GO for sandbox/demo. Blockers included env validation, payment-link deactivation, silent webhook mismatches, mock routers/admin fake data, no deploy/host/domain, no terms/privacy/refund. §4–§5 exist to close these. |
| Dec 23, 2026 | PR #6 and PR #7 merged to `main` (`4599ed4`). PR #10 opened for backend money hardening + mock gating. |
| Dec 23, 2026 | Conew site teardown completed; findings recorded in §6. |
| Dec 23, 2026 | Randy directed this source of truth into GitHub so the AIs don't drift. Modular core + replaceable plugins (§2), Mosaic front-door-only boundary (§3), and the money rules (§5) are the implemented plan. |

## 8. Anti-drift rules for AIs and humans

1. **Read this file first** before planning, coding, or reviewing Legz work.
2. **Update this file in the same PR** as any architecture, vendor, money,
   or feature-rule change. A change that contradicts this file without
   updating it is drift and gets sent back.
3. **Quote Randy's spec** in the PR/brief when implementing his direction;
   build from the quote, not a paraphrase.
4. **No vendor hard-wiring.** Plugins go behind adapters with
   `OFF`/`DRAFT`/`AUTO`; core runs with plugins off.
5. **No fake data** (§4). Mock/demo surfaces are gated or labeled.
6. **Evidence before "done":** tests run, output shown, state verified on
   `origin/main` — not "should work."
7. **Local vs live honesty:** say exactly which one you mean (§6). Merged ≠
   deployed ≠ verified against Square.
8. **Approval boundaries:** no deploy, no live credentials, no live money,
   no domain/DNS change, and no messages to Heather/customers without
   Randy's explicit scoped approval. Docs-only PRs that are clean and
   verified may merge; anything touching money paths gets Randy's word.
9. **No secrets in the repo** — including in docs, examples, and PR text.

# Legz and Co — Website Update

Brand: **Legz and Co** (Legz with a Z) — custom apparel & design, Mobile, Alabama.
Diamond-crown gold logo retained. This branch adapts the Vibe / Royal Press Pod
architecture into the Legz and Co storefront.

## What changed (Space prototype, verified Dec 11, 2026)

- Cinematic scroll hero, "The Anatomy of a Tee": pinned dark-blue scroll
  sequence where the garment builds layer by layer
  (01 The blank -> 02 The ink -> 03 The crown -> 04 Pressed for the few),
  smooth lerped scrubbing, parallax backdrop, gold spotlight, diamond
  sparkles, numbered stage jump buttons, progress rail, Skip intro control.
  Reduced-motion users get the finished frame.
- Brand display renamed to "Legz and Co" throughout website and Square
  studio UI. Crown logo image kept as-is.
- Full storefront intact: shop, customizer, cart, checkout, orders,
  wishlist, bundles, marketplace, AI design generator, AI assistant,
  spinner, loyalty, referrals, support, admin & architecture view.
- Square Design Studio tab intact: six style directions, design/UI
  controls, Square playbook, fee calculator, launch checklist.
- Checkout in the prototype records orders without charging a card.
  Stripe is the production handoff.

## Architecture (from vibe)

React 19 + Vite SPA, TailwindCSS 4, shadcn/ui, Wouter, TanStack Query +
tRPC client; Express 4 + tRPC 11 feature routers; MySQL via Drizzle ORM;
JWT HTTP-only cookies; Stripe checkout; asset storage; AI assistant +
design generation.

## Audit findings — MUST FIX before real orders

Independent repo audit + ChatGPT architecture review (Dec 11, 2026) agree:
keep the architecture, harden the commerce engine first.

Critical:
1. Client-controlled pricing: orders.create / cart accept client-supplied
   prices and totals with no server recomputation (server/routers.ts).
2. Forgeable Stripe webhook: handleWebhook is a client-callable tRPC
   mutation with no signature verification (server/routers/payment.ts).
   Needs a dedicated raw-body POST /api/webhooks/stripe with
   STRIPE_WEBHOOK_SECRET verification, idempotency, amount/order matching.
3. Refunds open to any logged-in user: refundPayment is not admin-only,
   no ownership check.
4. Cart IDOR (removeItem/updateQuantity by bare ID) and self-serve
   loyalty points (loyalty.addPoints).
5. README vs code drift: no OpenAI/S3 in code — Manus OAuth, Manus Forge
   LLM/storage proxy. .env.example does not match required env vars.
   Admin router imported but never mounted. Design/marketing routers are
   stubs. Duplicate referral systems (Math.random vs nanoid).
   Migrations messy; one test in repo.

Gate launch on server-side pricing, ownership checks, signed Stripe
webhook, admin-only refunds, and a Manus-vs-replace decision for
auth/storage/AI.

## Next

- Design Arena front-page theme exploration in progress; winning theme
  feeds this branch.
- Separate visual rebrand from commerce-hardening changes for review.

---

## Dec 12, 2026 — P0 fixes, rebrand, Square (this commit)

Randy approved: fix the problems, change the name, use the logo,
connect to Square. Implemented on `legz-and-co-website` only.
**Not merged, not deployed — both still need Randy's word.**

### Fixed (P0s, verified in code before editing)

1. **Server-side pricing** (`server/pricing.ts`, `server/db.ts:priceItems`):
   cart + orders compute totals from DB product base price + variant
   modifier, integer cents, shipping free >$100 else $10, 8% tax.
   Client money fields removed from input schemas and all client callers
   (Checkout, ProductDetail, ProductCustomizer, Wishlist). Checkout page
   no longer collects card fields at all.
2. **Ownership / IDOR**: cart remove/update now constrain by customer via
   join (`getOwnedCartItem`); order/payment status + checkout check the
   caller owns the order (admin exempt); shipping/billing address IDs
   validated as owned. Orders.create returns the real insert ID (was
   "latest order" race).
3. **Refunds admin-only** (`adminProcedure`: management_admin/super_admin),
   verify stored Square payment belongs to the order, cap at paid amount.
4. **Forgeable webhook removed**: old Stripe `handleWebhook` tRPC mutation
   and all Stripe procedures deleted; `stripe` dependency removed.
   No client-callable path can mark an order paid.
5. **Loyalty**: `addPoints` is admin-only with explicit customerId.
6. **AI cost exposure**: design generation + assistant now require auth;
   design generation has a per-user daily cap
   (`AI_DAILY_LIMIT_PER_USER`, default 20, in-memory — resets on restart,
   move to DB/Redis before scale) and 1000-char prompt caps.

### Rebrand + logo

- Central config `shared/brand.ts`: **Legz and Co**, tagline
  "Wear Your Identity", logo paths.
- Diamond-crown logo copied to `client/public/legz-co-logo-dark.png` +
  `legz-co-logo-light.png` (resized to 800px), used in Home header/footer,
  favicon in `client/index.html`, title/meta/OG updated. User-visible
  "Vibe"/"Royal Press Pod" removed from client, server prompts, README.
- Home.tsx in this repo has NO cinematic hero (that lives in the Space
  prototype). Per scope, hero not rebuilt here — next phase: port
  "The Anatomy of a Tee" scroll sequence into Home.tsx.

### Square (replaces Stripe)

- `server/square.ts`: Payment Links hosted checkout via plain fetch,
  `reference_id` = internal order id, idempotency key `legz-order-<id>`,
  shipping/tax as line items so Square total == server total.
  Refunds via `POST /v2/refunds`.
- `payment.createCheckout`: owner-only; re-prices from DB and refuses if
  stored total no longer matches. Demo mode returns no checkout URL.
- `POST /api/webhooks/square` (`server/webhook.ts`, raw body before JSON
  parser): HMAC-SHA256 signature verified constant-time; **503 if
  signature key/notification URL unset**; marks paid only on COMPLETED
  payment with matching amount/currency; idempotent on `event_id` via
  new `processedWebhookEvents` table; handles `refund.updated`.
- Schema: orders gain `paymentProvider`, `paymentStatus`,
  `squarePaymentId`, `squarePaymentLinkId`, `squareOrderId`,
  `squareCheckoutUrl`. **Run `pnpm db:migrate`** (one baseline, see docs/database.md)
  on a **fresh, empty** database before deploying. The baseline creates every
  table, so a database built from the legacy 0000/0002 files must be exported
  (data only) and re-imported into a fresh migrated database, never migrated in place (migration history has duplicate 0000 files; no
  migration was run against any real DB).
- `.env.example` rewritten to what code actually reads (Manus OAuth/Forge
  vars in; unused Stripe/AWS/OpenAI vars out — verified by grep).

### Randy: Square setup to go live (never paste secrets in chat)

1. developer.squareup.com → create app (sandbox first).
2. Copy **Sandbox Access Token** + **Location ID** into hosting env:
   `SQUARE_ACCESS_TOKEN`, `SQUARE_LOCATION_ID`,
   `SQUARE_ENVIRONMENT=sandbox`, `PAYMENT_MODE=square`.
3. Webhooks → add subscription: URL
   `https://YOUR-DOMAIN/api/webhooks/square`, events
   `payment.created`, `payment.updated`, `refund.updated`.
   Copy its **Signature Key** → `SQUARE_WEBHOOK_SIGNATURE_KEY`, and set
   `SQUARE_WEBHOOK_NOTIFICATION_URL` to that exact URL.
4. Run `pnpm db:migrate` against MySQL (docs/database.md).
5. Test in sandbox (Square test card 4111 1111 1111 1111), confirm order
   flips to confirmed/paid only after webhook.
6. Production: swap in production token/location,
   `SQUARE_ENVIRONMENT=production`, new webhook subscription + key.
   Until then `PAYMENT_MODE=demo`: orders recorded, never charged,
   never marked paid.

### Remaining P1s (not in this pass)

- Manus lock-in: OAuth, Forge LLM/storage proxy — decide replace vs keep;
  customer login should not depend on a dev platform.
- DB: no FKs/transactions around order+items creation; payment vs
  fulfillment status still one column + paymentStatus; migration cleanup.
- SEO/prerender for product pages; cinematic hero port (above).
- AI quota persistence (DB/Redis), assistant token caps.
- Admin/bundles routers imported but not mounted; design/marketing stubs;
  duplicate referral systems; `pnpm-lock.yaml` needs regen after stripe
  removal (`pnpm install`).
- Session cookie hardening review (1-year expiry, SameSite/CSRF).

---

## Dec 12, 2026 — Phase 2: AI operations (this commit)

Randy: AI customer service, AI answering customer calls, owner runs the
business with barely any legwork, auto-posting to all social media,
answering incoming messages. Built demo/provider-ready — **no live
provider connected yet** (no tokens/number/LLM key supplied); missing
credentials queue as `queued_not_connected`, never fake sent/published.

- Website AI chat widget + CS core (`server/customerService.ts`): KB +
  catalog answers, order lookup with email verification, escalation to
  ticket + owner notification for complaints/refunds/human/low-confidence.
  Optional OpenAI-compatible LLM; deterministic KB works with no key.
- Unified inbox (`server/channels.ts`, `server/opsWebhooks.ts`): Meta
  Messenger/Instagram, Twilio SMS/WhatsApp, email webhook; signature
  verification; OFF/DRAFT/AUTO per channel, DRAFT default.
- AI phone (`server/voice.ts`): Twilio Voice TwiML speech loop, transfer
  to owner, voicemail, call log. Twilio chosen over Vapi/Retell on cost.
- Social (`server/social.ts`): draft generation for FB/IG/TikTok/X/
  Threads/Pinterest/YouTube, approval queue, publishers via official
  APIs; app-review/audit gates documented.
- Owner Command Center `/admin/command-center`: digest, inbox one-tap
  approve, escalations, calls, posts, automation toggles, kill switch.
  Admin router fixed/mounted (was fake + unmounted).
- Schema in the baseline migration (`pnpm db:migrate`); in-memory demo
  mode clearly labeled when no DB.
- Full setup/costs/gaps: `docs/ai-operations.md`.

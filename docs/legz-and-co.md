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

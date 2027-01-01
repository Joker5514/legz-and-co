# Legz & Co — Modular Plugin Architecture

Steer (Randy, Dec 23 2026): break Legz into pieces, get the core site running
first, then plug-ins. **Core must run with every plugin OFF.**

## Core vs plugin boundary

**Core (modular monolith, always on):** storefront, catalog, cart/checkout,
orders, Owner Simple, Square payments. Core routes never import plugin
adapters; the only bridge is `server/routers/plugins.ts`.

**Plugins (replaceable adapters, OFF by default):**

| Plugin id | Primary provider | Fallback | AUTO scope |
|---|---|---|---|
| `blog` | internal (no provider) | — | Published posts public; drafts admin-only; publishing is human |
| `design_studio` | Ideogram (slogan / transparent PNG) | Recraft (vector) | Generate previews only; save needs spelling QA + customer action |
| `customer_service` | Crisp (if SMS mandatory) | Tidio (lean, no SMS), internal | FAQ only; money/refund/complaint/order-change → human handoff |
| `suppliers` | Jiffy | S&S Activewear, SanMar (trade), Printify/Printful (POD fallback) | Price/COGS lookup only; never places orders |
| `ai_calls` | Retell voice runtime on a **Twilio-owned number** | TwiML → shop cell → voicemail + SMS | FAQ, order status, SMS Square link, warm transfer; never card by voice |
| `outreach_social_ads` | Zernio | Buffer | Schedules already-approved drafts only; draft-approval gate always |
| `virtual_try_on` | NVIDIA image API free credits (optional) + internal demo composite | Gemini image API, then generic image-edit provider (fallbacks) | Customer preview only at `/try-on`; never price/cart/checkout |

Contracts live in `shared/plugins.ts`; registry/gates in
`server/plugins/registry.ts`; adapter interfaces + stubs in
`server/plugins/adapters.ts`. No vendor SDK is hard-wired into core. We do
**not** build our own telephony stack now — third-party voice runtime,
Randy-owned orchestration/data/contracts, so the provider can be swapped
(the public number stays Twilio-owned, not Retell's).

## Modes and gates

- `OFF` (fail-closed default) → `DRAFT` (human approves every output) →
  `AUTO` (narrow scope above).
- Modes persist as JSON in `systemSettings` key `plugin_settings` (same
  pattern as `ops_settings` / `owner_store_settings`). Missing/corrupt row,
  or no DB, collapses to all-OFF.
- A plugin cannot leave OFF until its provider env vars are present
  (presence check only; values never leave the server or appear in status).
- `plugins.status` / `plugins.setMode` are **admin-only**.
- Stubs throw `PRECONDITION_FAILED` with an explicit reason (off /
  not-configured / not-connected). They never return fake previews, replies,
  prices, posts or success.

## Data ownership

Randy owns: plugin modes, customer/order/ticket records, design requests +
personalization (`customizationData` on the cart line), call-event records,
outreach drafts + approvals, COGS inputs. Providers hold only what their
runtime needs; provider ids are stored as opaque references. Swapping a
provider = new adapter implementing the same interface + env change; core
and stored data do not change.

## Per-plugin contracts

- **Customer service:** inbound message → plan (`draft_reply` in DRAFT,
  `auto_faq` in AUTO, `human_handoff` on money/refund/complaint/
  order-change triggers, linked to a core support ticket). Pilot DRAFT for
  ~2 weeks, then AUTO for FAQs only.
- **Suppliers:** blank/DTF catalog search shape; COGS calculator
  (blank + print + packaging + fees, margin at retail). Static provider
  records are labelled estimates, never live prices. No purchases/accounts.
- **Design studio:** text-bar prompt + exact words + style/size/color/
  placement (`/design-studio`). Preview contract
  `{imageUrl, transparentPngUrl, spellingReadback, qaStatus}`. Spelling
  read-back must match the exact text or save-to-cart is blocked
  server-side. Unconfigured provider shows an honest not-configured state.
- **AI calls:** call events, recording announcement, warm transfer, SMS
  Square payment link. Never cards by voice.
- **Outreach:** drafts with `approval: pending|approved|rejected`; nothing
  posts without approval in any mode.

## Pilot order

1. **Core live first** (storefront, catalog, cart/checkout, orders, Owner
   Simple, Square) with all plugins OFF.
2. Design studio: stub → Ideogram provider (Recraft fallback), QA gate on.
3. Customer service in DRAFT, then AUTO FAQs only.
4. Suppliers COGS (Jiffy first; S&S/SanMar trade accounts later).
5. AI calls pilot (Retell on Twilio-owned number, voicemail/SMS fallback).
6. Outreach/social/ads with draft approval.

## Run costs (Dec 23 2026 sourcing — RE-VERIFY at signup)

Prices below are sourcing estimates, not quotes. No signups have been made.

- AI calls: Retell on Twilio-owned number ~$0.09–0.15/min.
- Customer service: Crisp Essentials ~$95/mo if SMS is mandatory;
  Tidio Lyro ~$39–75/mo lean, no SMS.
- Outreach: Zernio ~$6/mo posting, draft-approval gate.
- Design: Ideogram ~$0.12/final transparent PNG; Recraft ~$0.08/SVG vector.
  QA spelling + alpha channel on every final.
- Suppliers: POD does not work at $10 tee / $18 crew. Jiffy Gildan 5000
  from ~$2.28, DTF gang ~$2.50/design, tee COGS ~$5.15, crew COGS ~$9.40
  trade. S&S/SanMar trade accounts later.

## Module registry + admin plug-ins (Dec 25, 2026)

Randy steer: extras are separate modular entities connected to the main
site and the admin; plug-ins are managed on the admin page, not the
customer side.

- **Manifest** per module in `shared/plugins.ts` (`PLUGIN_DEFINITIONS`):
  description, category, customer surface (or admin-only), credential
  guidance, required env names, AUTO scope. Modules: `blog` (content,
  internal), `customer_service`, `outreach_social_ads` (customer
  sourcing/outreach), `ai_calls` (Twilio number + voice runtime),
  `design_studio`, `suppliers`.
- **Admin page** `/admin/modules` (Tech/Admin nav "Modules & plug-ins"):
  toggle OFF/DRAFT/AUTO per module, masked credential status (env name +
  set/missing only), plug-in guidance. Secrets are plugged in via hosting
  env vars only — never typed into admin, stored in DB, or sent in chat.
- **Customer side:** `plugins.publicModules` returns visibility booleans;
  a surface renders only when AUTO + configured. OFF/DRAFT = invisible
  (header + footer Blog links hidden, `/blog` shows an honest
  not-switched-on note). Internal customer-service/outreach channel
  modes (`ops_settings`) obey the same matrix: Owner OFF/DRAFT,
  Developer AUTO; OFF blocks approve-send/publish, and AUTO never
  auto-approves a social/outreach draft.
  Admin-only modules (customer service, outreach, AI calls, suppliers)
  never render customer-side.
- **Blog module** is real: `blogPosts` table (migration
  `0004_blog_module`), admin CRUD in the Modules page (draft vs
  published), public `/blog` + `/blog/:slug` when AUTO. No fake posts.
- Other modules remain honest contract stubs until providers are plugged
  in: no fake AI replies, calls, sends, or posts.


## Virtual Try-On (`virtual_try_on`, Jan 1 2027)

Legz & Co's own try-on — no third-party workflow platform. Customer surface
`/try-on`, linked from product pages; footer link renders only in AUTO.

- **Demo mode (default, no keys, no cost):** garment image overlaid on the
  customer's photo or a stock pose entirely in their browser (position/scale
  sliders, size-aware width, PNG download). The photo is never uploaded or
  stored. Labeled "Demo preview — not an AI render" everywhere, including
  the downloaded image.
- **AI mode (optional, NVIDIA free credits first):** provider chain
  NVIDIA → Gemini → generic → honest demo, decided server-side from env
  presence; the rendering provider is returned in result metadata.
  1. **NVIDIA (primary):** set `NVIDIA_API_KEY` (or `NVIDIA_NIM_API_KEY`,
     free key from build.nvidia.com) in hosting settings.
     `server/_core/nvidiaImage.ts` calls
     `ai.api.nvidia.com/v1/genai/{model}` — FLUX.1-schnell
     (`NVIDIA_IMAGE_MODEL`) for Design-with-AI text/variations,
     FLUX.1-kontext-dev (`NVIDIA_IMAGE_EDIT_MODEL`) single-image edit
     for try-on/refine. **Cost:** ~$0 until the free trial credits run
     out; the credit amount is unpublished, terms are prototyping, and
     it is **not unlimited** — check the balance at build.nvidia.com.
     **Caveats:** kontext sees only the person photo; the garment is
     described from catalog name/color/size, so exact artwork/text
     fidelity is weaker than Gemini's two-image edit. Worse, NVIDIA's
     hosted-preview docs limit kontext to a predefined set of example
     images, so real customer-photo editing on the free endpoint is
     **unverified** and may be rejected. Edit is on by default
     (`NVIDIA_IMAGE_EDIT_ENABLED=0/false/off/no` skips it; text-to-image
     still uses NVIDIA), failures fall through to Gemini/generic when
     configured, and with no fallback the honest error surfaces — never
     a fake AI image. Schnell text-to-image is the solid free win.
  2. **Gemini (paid fallback):** set `GEMINI_API_KEY` (or
     `GOOGLE_API_KEY`). Server calls Google Gemini `generateContent`
     (`server/_core/geminiImage.ts`) with the person photo (image 1) +
     garment image (image 2) + a preserve-face/background, exact-design
     prompt; result returns as a data URL, labeled "AI preview — fit
     and colors are approximate". Photo passes through for generation
     only; this server stores nothing. The same chain powers
     Design-with-AI text/variations/refine
     (`server/_core/imageGeneration.ts`, NVIDIA → Gemini → legacy
     Forge; honest demo until a key is plugged in).
     - **Cost:** ~$0.039/render, **no free API tier** — billing must be
       enabled on Randy's Google project or calls fail with an auth
       error. Worst case at defaults: per-user try-on cap 20/day =
       $0.78/user/day; store-wide image cap `IMAGE_DAILY_LIMIT_GLOBAL`
       (alias `GEMINI_IMAGE_DAILY_LIMIT_GLOBAL`, default 100/day,
       shared with Design-with-AI) = ~$3.90/day ceiling if every
       render lands on Gemini.
     - **Model:** `GEMINI_IMAGE_MODEL`, default `gemini-2.5-flash-image`
       (GA, multi-image fusion up to 3 inputs). Earliest shutdown
       **Mar 15 2027**. Google recommends
       `gemini-3.1-flash-lite-image` (~$0.0336/1K) but it is NOT
       optimized for multiple reference inputs — do not switch try-on
       to it without verifying multi-reference quality; switching is
       env-only.
  3. **Generic fallback:** `TRYON_PROVIDER_URL` +
     `TRYON_PROVIDER_API_KEY` still work (POST JSON, expects
     `{imageUrl}` https) when NVIDIA/Gemini are unset or NVIDIA editing
     fails with no Gemini key. Provider failure errors explicitly.
- **Gates:** OFF blocks all; DRAFT = Owner/Developer preview; AUTO =
  customers. Generate requires sign-in, consent checkbox ("my photo / I have
  permission"), JPG/PNG/WebP ≤5 MB with magic-byte check, burst limit
  10/min, daily cap `TRYON_DAILY_LIMIT_PER_USER` (default 20), and the
  store-wide image cap above (demo renders never consume it).
- Contract: `shared/tryOn.ts`; adapter: `server/plugins/tryOn.ts` +
  `server/_core/nvidiaImage.ts` + `server/_core/geminiImage.ts`; tests
  also `server/nvidiaImage.test.ts` + `server/geminiImage.test.ts`; route:
  `plugins.virtualTryOn` in `server/routers/plugins.ts`; page:
  `client/src/pages/VirtualTryOn.tsx`; tests: `server/tryOn.test.ts`.

# Environment matrix — Legz & Co

Audited Dec 25, 2026 against actual code usage (per key across
`client/src`, `server`, `shared`, `scripts`, `vite.config.ts`).
`.env.example` carries 67 keys: the 62 runtime/build keys plus the
2 optional analytics build keys and 3 local/staging tooling keys
below, which code read but the example/matrix previously omitted.
Every example key is read by code; every key code reads is listed. Production (`NODE_ENV=production`)
refuses to start when required-prod keys are missing/invalid or a
feature group is half-configured (`server/envValidation.ts`); demo/dev
boot with blanks exactly as before. Startup errors name keys, never values.

## Required in production (core)

| Key | Why |
|---|---|
| `DATABASE_URL` | MySQL via Drizzle; must be `mysql://` |
| `JWT_SECRET` | Session signing; ≥32 random chars, no placeholders |
| `VITE_APP_ID` | Manus OAuth client id |
| `OAUTH_SERVER_URL` | Manus OAuth server (https) |
| `VITE_OAUTH_PORTAL_URL` | Manus sign-in portal (https) |
| `DEVELOPER_OPEN_ID` or `OWNER_OPEN_ID` | Developer login (Randy, super_admin); `OWNER_OPEN_ID` is the legacy name — at least one of the two is enforced at boot (see docs/ROLES.md) |
| `PUBLIC_BASE_URL` or `VITE_FRONTEND_URL` | Real site URL for redirects/links (https; one of the two) |
| `PAYMENT_MODE` | Must be explicit: `demo` (never charges) or `square` |
| `NODE_ENV` | Set to `production` to arm this validation |

## Required when the feature is on (all-or-nothing groups)

| Feature | Keys |
|---|---|
| Square payments (`PAYMENT_MODE=square`, enforced in every env by `validateSquareConfig`) | `SQUARE_ACCESS_TOKEN`, `SQUARE_LOCATION_ID`, `SQUARE_WEBHOOK_SIGNATURE_KEY`, `SQUARE_WEBHOOK_NOTIFICATION_URL` (exact https webhook URL), `SQUARE_ENVIRONMENT` (`sandbox`/`production`), `SQUARE_MERCHANT_ID` (required when `SQUARE_ENVIRONMENT=production`; must match the OAuth-connected merchant or publish/checkout pause) |
| Square connect/import (owner signs in to Square) | `SQUARE_OAUTH_CLIENT_ID`, `SQUARE_OAUTH_CLIENT_SECRET`, `SQUARE_OAUTH_REDIRECT_URI` (https, path must be `/owner/switch` — that page completes the connect), `SQUARE_TOKEN_ENCRYPTION_KEY` (32-byte base64/hex, keep stable) |
| Manus Forge (LLM/image/storage) | `BUILT_IN_FORGE_API_URL`, `BUILT_IN_FORGE_API_KEY` |
| NVIDIA image API — PRIMARY (Design-with-AI + Virtual Try-On AI renders; free trial credits from build.nvidia.com, amount unpublished, prototyping terms, NOT unlimited) | `NVIDIA_API_KEY` (or `NVIDIA_NIM_API_KEY`); optional `NVIDIA_IMAGE_MODEL` (default `black-forest-labs/flux.1-schnell`), `NVIDIA_IMAGE_EDIT_MODEL` (default `black-forest-labs/flux.1-kontext-dev`), `NVIDIA_IMAGE_EDIT_ENABLED` (default on; `0` skips NVIDIA photo editing — hosted-preview editing of real photos is unverified), `IMAGE_DAILY_LIMIT_GLOBAL` (default 100/day store-wide across the chain) |
| Gemini image API — paid fallback (~$0.039/render, NO free tier — billing must be enabled on the Google project) | `GEMINI_API_KEY` (or `GOOGLE_API_KEY`); optional `GEMINI_IMAGE_MODEL` (default `gemini-2.5-flash-image`); `GEMINI_IMAGE_DAILY_LIMIT_GLOBAL` remains a working alias for `IMAGE_DAILY_LIMIT_GLOBAL` |
| LLM (OpenAI-compatible; falls back to Forge, then KB) | `LLM_API_KEY` (+ optional `LLM_BASE_URL`, `LLM_MODEL`) |
| Meta / Instagram | `META_PAGE_ID` + `META_PAGE_ACCESS_TOKEN`; `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `INSTAGRAM_ACCOUNT_ID` for webhooks/IG |
| WhatsApp | `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN` |
| Twilio SMS/calls | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER` (+ `OWNER_TRANSFER_NUMBER` for warm transfer) |
| Email | `RESEND_API_KEY` + `EMAIL_FROM`; `INBOUND_WEBHOOK_SECRET` for inbound |
| Social publishing | `THREADS_USER_ID`+`THREADS_ACCESS_TOKEN`, `X_ACCESS_TOKEN`, `TIKTOK_ACCESS_TOKEN`, `PINTEREST_ACCESS_TOKEN`+`PINTEREST_BOARD_ID` |
| Plugins (OFF by default; presence = "configured") | `IDEOGRAM_API_KEY`, `CUSTOMER_SERVICE_PROVIDER_API_KEY`, `SUPPLIER_PROVIDER_API_KEY`, `RETELL_API_KEY`, `OUTREACH_PROVIDER_API_KEY`; Virtual Try-On demo needs no keys; AI renders use the NVIDIA → Gemini chain above, generic `TRYON_PROVIDER_URL` + `TRYON_PROVIDER_API_KEY` as last fallback (+ `TRYON_DAILY_LIMIT_PER_USER`, default 20) |
| Store Owner login (Heather, management_admin) | `STORE_OWNER_OPEN_ID` — not boot-enforced (staging demo boots before her openId exists), but required before she can sign in as owner |
| Analytics (Umami, build-time) | `VITE_ANALYTICS_ENDPOINT` + `VITE_ANALYTICS_WEBSITE_ID` (both or neither; Docker build args) |

## Optional (safe defaults)

`PORT` (3000), `APP_ORIGINS` (extra CSRF origins), `PAYMENTS_KILL_SWITCH`
(owner emergency stop), `SQUARE_REDIRECT_URL` (defaults to frontend URL),
`SQUARE_PAYMENT_LINK_TTL_HOURS` (72; unpaid Square links are deactivated after this), `SQUARE_TERMINAL_DEVICE_ID` (paired Square Terminal for in-person POS; unset = Terminal method unavailable, see docs/APP.md), `AI_DAILY_LIMIT_PER_USER` (20), `AI_CHAT_IP_LIMIT` (60),
`AI_CHAT_DAILY_CAP` (2000), `META_GRAPH_VERSION` (v21.0),
`TIKTOK_PRIVACY_LEVEL` (SELF_ONLY), `REQUIRE_VITE_ENV` (build-time guard; Dockerfile defaults it to `1` — on Railway set `1`, never blank),
`ENABLE_MOCK_DEMO_ROUTES` (dev only; refused in production).

## Local/staging tooling only (never on the production host)

`DEMO_SEED` (`=1` arms `scripts/seed-demo.mjs`; it also refuses
production and non-demo database names), `MIGRATION_CHECK_URL`
(`pnpm db:check` drops/recreates that database), `TEST_DATABASE_URL`
(integration suite; database name must contain `test`, it is reset).

## Dead — removed

- `RECRAFT_API_KEY` — no code reads it (design plugin requires only
  `IDEOGRAM_API_KEY` in `shared/plugins.ts`). Re-add when a Recraft
  adapter actually lands.

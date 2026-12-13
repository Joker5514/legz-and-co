# Legz and Co — AI Operations (Phase 2, Dec 12 2026)

Randy's direction: AI handles customer service, answers customer calls,
owner runs the business with barely any legwork, website posts to all
social media automatically and answers incoming messages.

**Honest state: everything below is built and tested in demo/provider-ready
mode. Nothing is live-connected yet** — no Square credentials, social
tokens, phone number, or LLM key have been supplied. Missing credentials
never fake success: sends/publishes queue as `queued_not_connected`,
webhooks refuse unverified events (503/401), demo orders are never paid.

## What works right now (no credentials)

- **Website AI chat widget** (every page): answers pricing/sizing/shipping/
  returns/custom/payment from the knowledge base + live catalog; order
  status only after order-number + checkout-email verification.
- **Escalation**: complaints, refunds, legal/angry, human requests,
  discount exceptions, and low-confidence questions create a ticket +
  owner notification. The AI never promises refunds/discounts and never
  invents prices/policies (KB/catalog only).
- **Owner Command Center** at `/admin/command-center` (management/super
  admin): daily digest, orders/revenue (demo-labeled), unified inbox with
  one-tap approve/edit/send, escalations, call log, social queue,
  per-channel OFF/DRAFT/AUTO toggles, AI kill switch, business hours.
  Default mode is **DRAFT** everywhere except website chat + phone:
  AI writes, owner approves. AUTO still holds escalations for the owner.
- **Social draft engine**: one topic → formatted drafts for Facebook,
  Instagram, TikTok, X, Threads, Pinterest, YouTube Shorts, queued for
  approval/scheduling. Nothing posts until approved AND connected.
- **Persistence**: with `DATABASE_URL` + `drizzle/0003_legz_ai_ops.sql`
  applied, conversations/inbox/calls/posts/KB/settings persist in MySQL.
  Without a DB it runs in clearly-labeled in-memory demo mode (resets on
  restart) — the Command Center shows which mode you're in.

## Architecture

- `server/customerService.ts` — intent classification, KB answers,
  escalation rules, optional LLM (OpenAI-compatible `LLM_*` env, else
  Manus Forge, else deterministic KB), daily digest.
- `server/channels.ts` — Meta/Twilio signature verification, payload
  normalization, outbound senders, OFF/DRAFT/AUTO gating.
- `server/social.ts` — draft generation, per-platform payload builders,
  publishers (Meta Graph, Threads, X, TikTok Direct Post, Pinterest).
- `server/voice.ts` + `server/opsWebhooks.ts` — Twilio Voice TwiML
  speech-gather loop over the same CS core, transfer/voicemail, call log;
  Meta/Twilio/email inbound webhooks into the unified inbox.
- `server/routers/ops.ts` — public chat (rate-limited) + admin ops API.
- Admin router fixed and mounted (was fake stats, never mounted).

## Plug it in later (Randy, Dec 12 2026)
Company social accounts don't exist yet — Randy creates them first.
Every connection is an open plug-in slot: create the account, plug its
credentials into hosting env, and it just works with no code change.
Until then drafts queue as `queued_not_connected` and nothing posts,
replies, or calls. The Command Center "Plug-in connections" panel shows
each slot (X/Twitter, Facebook, Instagram, Threads, TikTok, Pinterest,
YouTube, WhatsApp, phone/SMS, email, Square, LLM), what to create first,
the handle to claim (@LegzAndCo / @legzandco — availability unverified,
claim the same handle everywhere), and which env names it's waiting on.
Suggested order: claim handles everywhere first (free, stops squatters),
then Meta (Page+IG+Threads in one app), X, TikTok, Pinterest, YouTube;
Square + Twilio when ready to sell/answer calls. Keep DRAFT mode until
each channel earns AUTO.

## Setup checklists (secrets into hosting env only, never chat)

### 1. LLM (optional — KB works without)
Set `LLM_API_KEY`, `LLM_BASE_URL` (e.g. `https://api.openai.com`),
`LLM_MODEL`. Or keep Manus Forge vars. Cost: pennies per conversation on
small models; rate limits + 1000-char caps already in code.

### 2. Phone calls — Twilio (recommended primary)
Why Twilio over Vapi/Retell: pay-as-you-go, no platform fee, one account
also covers SMS. Checked Dec 12 2026: US local number ~$1.15/mo,
inbound $0.0085/min, Gather speech recognition $0.02/use, basic TTS free
(https://www.twilio.com/en-us/voice/pricing/us). A 3-minute AI call with
~4 speech turns ≈ $0.11. ConversationRelay ($0.07/min extra) is the
upgrade path for natural real-time conversation; Vapi/Retell add platform
fees on top of similar telephony — not worth it at this volume.
1. twilio.com → buy a local number (~$1.15/mo).
2. Env: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`,
   `OWNER_TRANSFER_NUMBER` (your cell for human transfer), `PUBLIC_BASE_URL`.
3. Number → Voice webhook: `POST https://YOUR-DOMAIN/api/voice/incoming`;
   status callback: `/api/voice/status`. SMS webhook:
   `/api/webhooks/twilio/sms`.
4. Call the number, ask about shipping, then ask for a human — verify
   transfer/voicemail + call log in Command Center.

### 3. Meta — Facebook Page, Instagram, Messenger/IG DMs
1. developers.facebook.com → create Business app, add Messenger +
   Instagram products. Link IG professional account to the Page.
2. Generate Page access token (`pages_messaging`, `pages_manage_posts`,
   `instagram_basic`, `instagram_manage_messages`, `instagram_content_publish`).
3. Env: `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` (you invent it),
   `META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN`, `INSTAGRAM_ACCOUNT_ID`.
4. Webhook callback `https://YOUR-DOMAIN/api/webhooks/meta`, subscribe
   Page to `messages`, `messaging_postbacks`, `feed`; IG to `messages`,
   `comments`. Replies must be within Meta's 24-hour messaging window.
5. App Review: messaging/posting for your own Page works in dev mode for
   app-role accounts; public/live use needs App Review + possibly
   Business Verification. Budget days, not minutes.

### 4. WhatsApp
Meta WhatsApp Cloud API: env `WHATSAPP_PHONE_NUMBER_ID`,
`WHATSAPP_ACCESS_TOKEN`; webhook `/api/webhooks/twilio/whatsapp` is the
Twilio route — for Meta-direct, point WhatsApp webhooks at the Meta
endpoint and extend normalization (documented gap). Twilio WhatsApp
sender is the faster start if already on Twilio.

### 5. X / Threads / TikTok / Pinterest / YouTube
- **X**: developer app + OAuth2 user token → `X_ACCESS_TOKEN`.
  Pay-per-use (checked Nov–Dec 2026): $0.015/post, $0.20 with URL.
- **Threads**: Meta Threads use case, `threads_content_publish` scope →
  `THREADS_USER_ID`, `THREADS_ACCESS_TOKEN` (60-day tokens, refresh
  needed). 250 posts/24h. Advanced Access needs App Review.
- **TikTok**: Content Posting API, `video.publish` scope approval, then
  a client **audit** before posts can be public (unaudited = private
  `SELF_ONLY`, our default). URL-pull needs verified domain.
  `TIKTOK_ACCESS_TOKEN`.
- **Pinterest**: app + board → `PINTEREST_ACCESS_TOKEN`, `PINTEREST_BOARD_ID`.
- **YouTube Shorts**: drafts generated; upload stays manual in YouTube
  Studio until an audited OAuth upload app exists (documented, not faked).
- TikTok/X **DM replies**: no general send API without approved scopes —
  those queue as `queued_not_connected` with instructions.

### 6. Email
Inbound: point your mail provider's inbound webhook (or a form) at
`POST /api/webhooks/email` with header `x-legz-secret: $INBOUND_WEBHOOK_SECRET`,
JSON `{from, name, subject, body, messageId}`. Outbound via Resend:
`RESEND_API_KEY`, `EMAIL_FROM` (verified domain).

### 7. Square (from phase 1)
See `docs/legz-and-co.md`. Apply `drizzle/0002_legz_square.sql` +
`drizzle/0003_legz_ai_ops.sql` before deploying.

## Monthly cost estimate (small volume)
| Item | Estimate |
|---|---|
| Twilio number + ~100 calls/mo | ~$1.15 + ~$11 |
| SMS (~200 msgs) | ~$2–4 (A2P 10DLC registration may apply) |
| LLM | $0 (KB only) to ~$5–20 |
| Meta/IG/Threads/TikTok/Pinterest APIs | $0 (review time is the cost) |
| X posts (~30/mo, no links) | ~$0.45 ($6 with links) |
| Resend email | $0 free tier to start |
| **Total** | **~$15–40/mo** at launch volume |

## Safety / guardrails
- DRAFT by default; AUTO never auto-sends escalations.
- AI kill switch in Command Center; per-channel OFF.
- Webhook signatures verified (Meta HMAC-SHA256, Twilio HMAC-SHA1,
  shared secret for email); unconfigured = refuse.
- Public chat rate-limited, message length capped; order info only after
  email verification; PII kept to what's needed for the ticket.
- Server-side pricing / ownership / Square webhook from phase 1 untouched.

## Remaining gaps (honest)
- No live provider has been tested end-to-end (no credentials yet).
- WhatsApp Meta-direct webhook normalization; TikTok/X DM sending;
  YouTube API upload; Threads token auto-refresh; scheduled-post cron
  (owner taps "Publish due approved" or wire a cron to that mutation);
  digest delivery channel (shown in Command Center; email/SMS digest
  needs Resend/Twilio + cron); KB editor UI (API exists: `ops.kbUpsert`);
  Manus OAuth/Forge lock-in and DB FK/transaction P1s from phase 1.

## Phase 4 (Dec 12 2026) — safeguards + legwork + reviews

Randy approved: draft-approve until real accounts plug in, human-handoff
fallback, Square kill switch, outbound receipts, plus legwork features
and a reviews page. All built draft-approve / not-connected-safe; nothing
posts, calls, messages, or charges without credentials + owner approval.

- **Human handoff**: phone + chat/inbox hand off on human request,
  complaint, refund, legal/chargeback, discount, distress keywords,
  low confidence, or 2 unanswered turns in a row. Transfer to
  `OWNER_TRANSFER_NUMBER` if set, else voicemail (phone) / ticket +
  owner notification with reason (`HANDOFF:<reason>`) and context
  summary. AI never improvises prices/policies during handoff.
- **Square kill switch**: `PAYMENTS_KILL_SWITCH=1` env OR the Command
  Center toggle instantly forces demo/no-charge even with credentials +
  `PAYMENT_MODE=square`. Checkout tells the customer payments are
  paused. Webhooks still verify signature, record a HELD receipt +
  owner notification, and do NOT mark paid/fulfill (event not marked
  processed, so reconcile after lifting). Default OFF. Admin refunds
  remain available.
- **Outbound receipts**: append-only log (Command Center, filterable)
  of every social post attempt, inbox/SMS/email send, phone outcome,
  Square checkout/refund/webhook: time, channel, target, status
  (sent/queued/not_connected/failed/blocked_opt_out/held/draft),
  provider id, actor (ai/owner/system), related order/ticket.
  Statuses are never upgraded or faked.
- **Consent/opt-out**: STOP/unsubscribe (SMS/WhatsApp/email) recorded
  and honored before any outbound draft/send; START opts back in.
  Blocked sends are receipted as `blocked_opt_out`.
- **Legwork drafts** (owner one-tap approve in Command Center):
  abandoned-cart recovery (stale active carts 24h+), post-delivery
  review requests linking to `/reviews`, escalation-to-FAQ drafts
  (KB entry starts disabled; owner approval publishes it).
- **Production queue**: per-order checklist received → artwork check →
  approved → printing → QC → shipped; printing blocked until artwork
  resolution/transparency/placement + garment-pulled are checked.
  Low-stock alerts from variant stock (threshold 5).
- **Connection health**: configured / not connected / manual / error
  (from failed receipts) per plug-in slot, env names only, no secrets.
- **Reviews page `/reviews`**: public, Legz and Co branding, approved
  reviews with stars, average rating, product links. Submit requires
  order number + checkout email verification and a DELIVERED order;
  one review per order item (unique). Reviews land pending for owner
  approve/reject/feature in Command Center; links/profanity are
  flagged for the owner, never auto-published. **No fake/seeded
  reviews** — empty state says "No reviews yet."
- **Migration**: apply `drizzle/0004_legz_phase4.sql` after 0002+0003
  (receipts/opt-outs/outreach/production/reviews tables). Without DB
  or before 0004, these run in labeled in-memory demo storage.
- Tests: `server/phase4.test.ts` (handoff, kill switch, receipts,
  opt-out, draft defaults, production gating, review validation).

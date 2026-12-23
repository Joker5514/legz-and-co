<div align="center">

# 👑 Legz and Co — Wear Your Identity

**Custom apparel & design — Mobile, Alabama. Full-stack storefront with Square checkout.**

> Dec 12, 2026: rebranded from Vibe / Royal Press Pod to **Legz and Co**, critical commerce/security fixes applied, payments moved to **Square** (demo mode until credentials are set). See `docs/legz-and-co.md`.

> **Source of truth:** read [`docs/LEGZ_SOURCE_OF_TRUTH.md`](docs/LEGZ_SOURCE_OF_TRUTH.md) first — the implemented plan, architecture, money rules, and anti-drift rules for every AI and human on this repo.

[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue?logo=typescript)](https://www.typescriptlang.org/)
[![React](https://img.shields.io/badge/React-19-61dafb?logo=react)](https://react.dev/)
[![tRPC](https://img.shields.io/badge/tRPC-11-398ccb?logo=trpc)](https://trpc.io/)
[![Drizzle ORM](https://img.shields.io/badge/Drizzle_ORM-0.44-C5F74F)](https://orm.drizzle.team/)
[![Square](https://img.shields.io/badge/Square-checkout-006aff)](https://squareup.com)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

</div>

---

## Overview

**Legz and Co** is a custom-apparel storefront: React 19 + Vite client, Express/tRPC API, MySQL via Drizzle ORM, Square hosted checkout with signature-verified webhooks, server-side pricing, and an AI shopping assistant + design generator.


---

## ✨ Features

| Domain | Capability |
|---|---|
| 🛒 **Shopping** | Product catalog, variants, cart, wishlist, checkout |
| 🎨 **Design Tools** | Product customizer, AI-powered design generator (text-to-image via LLM) |
| 🤖 **AI Assistant** | Conversational shopping assistant (streaming, multi-turn) |
| 💳 **Payments** | Square hosted checkout (Payment Links), verified webhooks, demo mode |
| 🎰 **Engagement** | Spin-the-wheel discount gamification |
| 🤝 **Referrals** | Code-based referral system with tracking |
| 🏆 **Loyalty** | Points-based loyalty account per customer |
| 🎁 **Bundles** | Product bundle listings and detail pages |
| 🌐 **Marketplace** | Sourced/approved products marketplace router |
| 🛠️ **Admin** | Audit log viewer, admin-scoped procedures |
| 📩 **Support** | Ticketing system (create/list/view) |
| 📣 **Marketing** | Campaign and marketing router |

---

## 🏗️ Architecture

```
vibe/
├── client/                  # React 19 + Vite SPA
│   └── src/
│       ├── pages/           # Route-level page components
│       ├── components/      # Shared UI (shadcn/ui + Radix)
│       ├── _core/           # tRPC client, auth context, providers
│       ├── hooks/           # Custom React hooks
│       ├── contexts/        # React contexts (cart, auth, etc.)
│       └── lib/             # Utility helpers
│
├── server/                  # Express + tRPC API
│   ├── _core/               # tRPC init, middleware, system router, cookies
│   ├── routers/             # Feature routers (payment, assistant, design, etc.)
│   ├── db.ts                # Drizzle query functions (all DB access)
│   ├── routers.ts           # Root AppRouter — composes all sub-routers
│   └── storage.ts           # AWS S3 presigned URL helpers
│
├── shared/                  # Shared constants & types (client + server)
├── drizzle/                 # Generated migrations
├── drizzle.config.ts        # Drizzle Kit config (MySQL)
├── vite.config.ts           # Vite + tRPC dev proxy config
└── vitest.config.ts         # Test runner config
```

**Request flow:**
```
Browser → Vite Dev Server (proxy /trpc → :3000)
                         ↓
              Express HTTP Server (tsx watch)
                         ↓
              tRPC Router (type-safe RPC)
                         ↓
              Drizzle ORM → MySQL
                         ↓
              Manus Forge (AI/storage) / Square (payments)
```

---

## 🧰 Tech Stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 7, TailwindCSS 4, shadcn/ui (Radix UI), Framer Motion |
| Routing (client) | Wouter 3 |
| Server state | TanStack Query v5 + tRPC React Query adapter |
| Backend | Express 4, tRPC 11, TypeScript ESM |
| Database | MySQL via Drizzle ORM 0.44 |
| Auth | JWT (jose), HTTP-only cookies |
| Payments | Square Payment Links API (hosted checkout) |
| Storage | Manus Forge proxy (P1: replace — see docs/legz-and-co.md) |
| AI | Manus Forge LLM/image (assistant + design generation) |
| Testing | Vitest 2 |
| Formatting | Prettier 3 |
| Package manager | pnpm 10 |

---

## 🚀 Getting Started

### Prerequisites

- Node.js ≥ 20
- pnpm ≥ 10 (`npm i -g pnpm`)
- MySQL 8+ database
- Square account (only for live payments; demo mode works without)

### 1. Clone & Install

```bash
git clone https://github.com/Joker5514/vibe.git
cd vibe
pnpm install
```

### 2. Configure Environment

```bash
cp .env.example .env
```

Edit `.env` with your credentials:

```env
DATABASE_URL=mysql://user:password@host:3306/legz_and_co
# JWT_SECRET: generate 32+ random bytes, e.g. openssl rand -base64 48 (never reuse an example value)
JWT_SECRET=
PAYMENT_MODE=demo
# For live Square: PAYMENT_MODE=square + the COMPLETE set
# SQUARE_ACCESS_TOKEN, SQUARE_LOCATION_ID, SQUARE_WEBHOOK_SIGNATURE_KEY,
# SQUARE_WEBHOOK_NOTIFICATION_URL (see .env.example).
# Partial Square config refuses to start; demo requires all SQUARE_* blank.
```

### 3. Run Database Migrations

```bash
pnpm db:push
```

### 4. Start Development Server

```bash
pnpm dev
```

Opens:
- Client: `http://localhost:5173`
- API: `http://localhost:3000`

### 5. Build for Production

```bash
pnpm build
pnpm start
```

---

## 📦 Available Scripts

| Script | Description |
|---|---|
| `pnpm dev` | Start dev server (hot-reload client + server) |
| `pnpm build` | Build client (Vite) + server (esbuild) for production |
| `pnpm start` | Run production build |
| `pnpm check` | TypeScript type-check (no emit) |
| `pnpm format` | Prettier format all files |
| `pnpm test` | Run Vitest test suite |
| `pnpm db:push` | Apply the journaled Drizzle migrations (see docs/database.md) |

---

## 🗺️ Page Routes

| Route | Page |
|---|---|
| `/` | Home / hero storefront |
| `/products` | Product catalog |
| `/products/:id` | Product detail |
| `/products/:id/customize` | Product customizer (canvas editor) |
| `/cart` | Shopping cart |
| `/checkout` | Square hosted checkout (demo mode until connected) |
| `/orders` | Order history |
| `/orders/:id` | Order detail |
| `/orders/confirmation` | Post-purchase confirmation |
| `/wishlist` | Saved items |
| `/design-generator` | AI design generator |
| `/ai-assistant` | AI shopping assistant (chat) |
| `/spinner` | Spin-the-wheel promotion |
| `/referrals` | Referral program |
| `/loyalty` | Loyalty points dashboard |
| `/profile` | User profile |
| `/support` | Support ticket center |
| `/admin/*` | Admin panel (admin role required) |
| `/showcase` | UI component showcase |

---

## 🔌 tRPC API Surface

The AppRouter (`server/routers.ts`) exposes the following namespaces:

```
auth         → me, logout
products     → list, getById, getVariants
cart         → getOrCreate, getItems, addItem, removeItem, updateQuantity
orders       → list, getById, create
wishlist     → list, add, remove
referrals    → generateCode, list
loyalty      → getAccount, addPoints
support      → createTicket, listTickets, getTicket
bundles      → list, getById
sourcedProducts → list
admin        → auditLogs (admin role)
payment      → createCheckout, getPaymentStatus, refundPayment (admin)
spinner      → (gamification)
referral     → (extended referral logic)
design       → (saved designs)
marketing    → (campaigns)
assistant    → (streaming AI chat)
designGeneration → (text-to-image via LLM)
marketplace  → (sourced product listings)
system       → (health / system info)
```

All protected procedures require a valid JWT session cookie. Admin procedures additionally verify an `admin` role claim.

---

## 🔐 Security Notes

- JWT tokens are stored in **HTTP-only cookies** — not `localStorage`.
- The `.env` file is gitignored; never commit secrets.
- Admin routes are gated by `adminProcedure` middleware — roles are `management_admin` / `super_admin` in `server/_core/trpc.ts`.
- Square webhooks are HMAC-verified in `server/webhook.ts` (`POST /api/webhooks/square`); unverified events are rejected, and the endpoint refuses to run unconfigured.
- Referral codes use `Math.random()` — consider upgrading to `nanoid` or `crypto.randomUUID()` for cryptographic randomness.

---

## 🧪 Testing

```bash
pnpm test
```

Current test coverage includes:
- `server/auth.logout.test.ts` — auth logout mutation
- `server/commerce.test.ts` — server pricing, ownership, demo mode, Square signature + payment-link shape

Extend test coverage in `server/` and `client/src/` using Vitest's `describe/it/expect` API. The `vitest.config.ts` is pre-configured for the monorepo structure.

---

## 📁 Environment Reference

See [`.env.example`](.env.example) for the full list of required environment variables with inline documentation.

---

## 📄 License

MIT © Joker5514

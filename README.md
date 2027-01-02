# HOEZ.online


18+ fictional AI girl companions on Robinhood Chain. Everything on the site is paid for with credits, topped up in
USDG (1 credit = 1 USDG = $1).

## Token
HOEZ, ticker $HO. Set `HOEZ_CONTRACT` once it launches. Telegram: t.me/solhoez.

## Stack

- Next.js (App Router), hosted anywhere that runs the `Dockerfile`
- Neon Postgres for credits, usage, creator earnings and the payment ledger
- Venice AI for girl chat and image generation
- viem for wallet auth and on-chain payment verification (USDG top-ups, creator payouts)

## Local development

```bash
npm install
cp .env.example .env.local   # fill in real values
psql "$DATABASE_URL" -f db/schema.sql   # base tables; everything else is created on first use
npm run dev
```

## Running on a server

The `Dockerfile` builds and starts the site on port 3000. Put it behind an HTTPS proxy (sign-in cookies need HTTPS)
that sets `X-Forwarded-For`, which the guest message limit counts by. Settings from `.env.example` are read when the
container starts. Uploads (ads, premium media, creator posts and avatars) use Neon S3-compatible object storage
and need the `NEON_S3_*` settings from `.env.example`; the app has no Vercel-specific storage dependency.

## Key routes

- `/girls` — the roster; `/girls/[id]` — chat with a girl (free messages, then credits or VIP)
- `/credits` — top up credits with USDG (sent to the treasury pool), buy VIP with credits ($HO payment is arranged by hand)
- `/marketplace` — premium girl photos/clips and creators' posts, filterable by category; unlocked with credits
- The Nia, Brielle and Yuna nude photo listings seed into Neon storage and the paid gallery on first catalog access.
- `/advertise` — spend credits on your own image/video ad in the girl-chat sidebar; `/owner/ads` reviews submissions
- `/creator` — sign up (18+, AI content only) to sell AI girl scenes and paid DMs (`/messages`). Creator sales
  split 80% to the creator's earnings / 20% platform; creators cash out earnings 1:1 in USDG
- `/owner/payouts` — the pool (USDG held vs. owed to creators vs. yours) and the cash-out queue; marking a payout
  paid checks the USDG transfer on chain. `/owner/marketplace`, `/owner/premium`, `/owner/reports` for moderation
- `/api/admin/payments-selftest` — owner-only health check of the payment plumbing
- `/owner` — password login for unlimited use with no wallet; `/owner/dashboard` — live revenue vs. Venice cost

## Pricing

Every price (free-message limits, pack sizes, VIP cost, batch rates) is an env var — see `.env.example` — so it can be retuned without a code change. `src/lib/pricing.ts` is the single source of truth the UI and API routes both read from.

# Vouchbook: backend system design

Status: built locally, 2026-12-05 (devnet; see section 10 for what is still open). Companion to `ARCHITECTURE.md` (which covers the programs and the
market lifecycle). This document covers where data lives, how it moves, and how the backend is
split from the web app so the system holds up under a lot of trading.

## 1. What the first version got wrong (all replaced now)

| First version | Problem at scale |
|---|---|
| Next.js API routes are the backend, in the same app as the UI | Secrets (`SPONSOR_SECRET`, `COINGECKO_API_KEY`, `PRIVY_APP_SECRET`, `REVIEW_TOKEN`) live in the frontend app's env; UI deploys restart the backend |
| `NEXT_PUBLIC_RPC_URL` holds the Alchemy URL with its key | Every `NEXT_PUBLIC_` value is compiled into the browser bundle, so the key is public today |
| Burner wallet secret key in `localStorage` | Any XSS or browser extension can read it; it is the user's money |
| Submissions, comments, moderation, feedback in JSON files under `apps/web/data/` | One process, one disk, full-file rewrites on every write, no queries, no indexes |
| Rate limits, caches, keeper state (`lastObserve`, `pageCache`) in process memory | Lost on restart, wrong as soon as there are two instances |
| Every browser reads the chain directly (`fetchMultiple`, `getSignaturesForAddress` capped at 200) | RPC cost grows with viewers, not with trades; history is truncated; no aggregates (volume, P&L, leaderboards) without rescanning |

## 2. Principle: the chain holds money and commitments, nothing else

On chain, because a user or a verifier must be able to check them without trusting us:

- **Market terms** (`take_registry` Take account): asset, pool, line(s), comparator, deadline,
  window, price source, creator side, quote hash.
- **Money**: pm-AMM bet vault, market, reserves, Yes/No mints, user positions and share balances.
- **Resolution**: observed value, outcome, evidence hash and evidence URI.

Off chain, everything else: who the user is, the review queue, comments, X post snapshots, news,
prices for charts, trade history, aggregates, caches. None of it moves money, and all of it can
be rebuilt from the chain plus our own records.

What we do **not** add on chain: comments, likes, profiles, watchlists, chance history, volume
counters. Each would cost a transaction and rent for data nobody needs to verify.

## 3. Components

```
                 ┌──────────────┐  signs txs (Privy embedded or extension wallet)
   browser ────▶ │  apps/web    │──────────────────────────────────────────┐
                 │ Next.js, UI  │  REST + WebSocket                        │
                 └──────┬───────┘                                          ▼
                        ▼                                             Solana RPC
                 ┌──────────────┐   reads    ┌───────────┐                 │
                 │ services/api │──────────▶ │  Valkey   │ cache, limits,  │
                 │ Bun + Hono   │            │ (Redis)   │ pub/sub         │
                 └──┬───────┬───┘            └─────▲─────┘                 │
          writes    │       │ analytics reads      │ live updates          │ logs / txs
                    ▼       ▼                      │                       ▼
              ┌─────────┐ ┌────────────┐     ┌─────┴──────┐        ┌────────────────┐
              │Postgres │ │ ClickHouse │◀────│  Redpanda  │◀───────│services/indexer│
              │  OLTP   │ │ analytics  │     │(Kafka API) │        │ chain → events │
              └────▲────┘ └────────────┘     └─────┬──────┘        └────────────────┘
                   │      projector consumer       │
                   └───────────────────────────────┘
              ┌────────────────┐
              │services/keeper │ jobs in Postgres, opens / observes / resolves markets
              └────────────────┘
```

| Service | Runtime | Job |
|---|---|---|
| `apps/web` | Next.js (frontend only) | Pages and components. No secrets except public IDs (Privy app ID). Talks only to `services/api` and to the user's wallet. |
| `services/api` | Bun + Hono | REST and WebSocket API, auth (Privy session verification), validation, rate limits, CoinGecko and X proxies, RPC proxy, faucet top-ups. Stateless; run N copies. |
| `services/indexer` | Bun | Follows the two programs, decodes instructions and account changes, publishes typed events to Redpanda. The only service that reads chain history. |
| `services/projector` | Bun | Consumes events, upserts current state into Postgres, publishes live updates to Valkey. |
| `services/keeper` | Bun | Today's keeper, with its state moved to Postgres and Valkey so it survives restarts and can run as more than one instance. |
| ClickHouse | | Consumes the same events straight from Redpanda (Kafka table engine), no code of ours in between. |

### Rust or Node

**Bun + TypeScript for everything off chain.** Reasons:

- The chain clients we depend on are TypeScript: `@pm-amm/sdk`, the Anchor client, our generated
  `take_registry` types in `packages/shared`. Rust would mean reimplementing pm-AMM decoding and
  pricing (`quoteSwap`) and keeping two copies in step.
- The backend is not in the trade's hot path. A trade is a transaction the user signs and sends;
  its speed is bounded by Solana, not by our server. Our servers do I/O (RPC, Postgres,
  ClickHouse, Valkey), where Rust's CPU advantage buys little.
- One language across web, API, keeper and shared types means one set of types for an event from
  the indexer to the UI.

Where Rust would earn its place later: an indexer on mainnet consuming a Yellowstone gRPC stream
at full Solana throughput. The indexer is deliberately its own service behind the Redpanda topic,
so it can be rewritten in Rust without touching anything downstream.

Unverified, to test first: that `@pm-amm/sdk` and `@anchor-lang/core` run under Bun's runtime.
If either breaks, that service runs on Node and still uses Bun as package manager and test runner.

## 4. Where each piece of data lives

### Postgres: the source of truth for app state

Transactional, relational, needs constraints and point lookups.

| Table | Holds | Today |
|---|---|---|
| `users` | Privy user id, X id and handle, wallet pubkeys, role (admin) | Privy session only |
| `submissions` | Proposed markets, review state, edits, reviewer, reason, `take_id` once opened | `submissions.json` |
| `x_posts` | Snapshot of the post a market is on: id, author, text, media URLs, created_at, fetched_at, `deleted_at` | fetched live; a deleted post loses its text |
| `markets` | One row per market: id, kind, terms (copied from chain), phase, current Yes price, reserves, volume, open interest, resolution. Projection of chain state plus our metadata (featured, hidden) | read from chain per page view |
| `positions` | Current holdings per (wallet, market): pre-market stake per side, Yes/No shares, cost basis, realised P&L | computed in the browser from 200 signatures |
| `comments`, `comment_likes` | Comments, replies (`parent_id`), likes as rows (unique per user) | `comments.json`, likes as a counter |
| `moderation`, `feedback` | Hidden items, reports, feedback | JSON files |
| `watchlist`, `user_prefs` | Bookmarks, odds format | `localStorage` |
| `keeper_jobs` | Per market: next step, next run time, attempts, last error, lease owner | in-memory Maps |
| `faucet_grants` | Wallet, IP hash, amount, time | in-memory Maps |
| `indexer_cursor` | Last processed slot / signature per program | none |

### ClickHouse: append-only history and aggregates

Large, immutable, queried by time range and aggregated.

| Table | Holds | Feeds |
|---|---|---|
| `market_events` | Every order, buy, sell, redeem, claim, refund, launch, resolve and void: signature, slot, time, market, wallet, side, back/fade, mUSDC, shares, Yes price after | Activity tab (`/api/activity`), per-wallet cash flows (`/api/flows`), volume |
| `asset_candles` | CoinGecko candles we have fetched (table ready, not yet written) | price chart without refetching |

`market_events` is filled by ClickHouse itself: a Kafka engine table reads `chain.events` and a
materialized view copies rows in, so no code of ours sits between Redpanda and ClickHouse. It is a
`ReplacingMergeTree` ordered by `(take_id, slot, id)` with `id = signature:ix_index`, and reads use
`FINAL`, so a replayed event cannot double count. Aggregate views (leaderboard, creator hit rate)
are a later step.

### Valkey (Redis-compatible): cache, limits, live fan-out

Everything here may be lost; it is rebuilt from Postgres or ClickHouse.

- **Hot snapshots**: market card data for the grid, one key per market, written by the projector.
  The markets page is one `MGET`, not N chain reads.
- **Upstream caches**: CoinGecko responses (pools, majors, news, Fear & Greed, candle pages), X
  syndication responses, with TTLs per endpoint.
- **Rate limits**: sliding windows per IP and per user (comments, likes, submissions, faucet).
  Shared by every API instance, unlike today's in-memory Maps.
- **Pub/sub**: `market:{id}` and `markets` channels. The API's WebSocket handler subscribes and
  pushes price and trade updates to the browser, replacing polling.
- **Locks**: short leases (keeper job lease is in Postgres; Valkey for things like "one CoinGecko
  refresh at a time").

### Redpanda (Kafka API): the event log, not a cache

Kafka is a durable, ordered log, not a cache; the cache role above belongs to Valkey. What the
log buys us: the indexer writes each chain event once, and several independent consumers
(Postgres projector, ClickHouse, live fan-out, later notifications) each read it at their own
pace, can be replayed from any point, and a slow consumer never slows the indexer.

Redpanda speaks the Kafka protocol in one binary without ZooKeeper or a JVM, so it is light enough
for a laptop and swappable for Kafka or a managed service later.

Topics: `chain.events` (keyed by market id, so one market's events stay in order),
`chain.events.dlq` for events a consumer could not apply.

Honest scale note: at devnet volume Valkey streams would do this job. Redpanda is chosen because
replay and multiple independent consumers are the point of the design, and moving off Valkey
streams later would mean rewriting every consumer.

## 5. Flows

### A trade

1. Browser builds the swap with `@pm-amm/sdk`, the user signs it in their wallet (Privy embedded
   or extension), and it is sent through `services/api`'s RPC proxy. The UI shows it as pending
   using the signature.
2. Indexer sees the confirmed transaction, decodes it, publishes a `trade` event (signature, slot,
   market, wallet, amounts, reserves after).
3. ClickHouse ingests it into `trades`. Projector updates `markets` (price, volume) and
   `positions` in Postgres in one transaction, guarded by `slot >= last_slot` so a replayed or
   out-of-order event cannot move state backwards, then writes the Valkey snapshot and publishes
   on `market:{id}`.
4. Every open market page gets the new price over WebSocket.

Commitment: the live UI uses `confirmed`. Anything that pays or ranks (leaderboards, P&L, keeper
decisions) only counts events re-checked at `finalized`. Projector marks rows as finalized.

### A market page view

`GET /markets/:id` returns the Postgres row (with the X post snapshot) from the Valkey snapshot
when present. Chart and activity come from ClickHouse. No browser chain reads except the user's own
balances.

### Keeper

Each tick the keeper takes a lease on a market's `keeper_jobs` row before acting on it (an upsert
that only succeeds when no other keeper holds an unexpired lease), so two keepers never act on the
same market and a crashed keeper's markets are picked up when its lease expires. Attempts, last
error and the observe backoff are columns, so they survive restarts. Approved submissions are
claimed with `UPDATE ... WHERE id IN (SELECT ... FOR UPDATE SKIP LOCKED)`, which moves the row out
of `approved` in the same statement, so a submission can never be opened twice. Candle pages and
the Fear & Greed read are cached in Valkey.

## 6. Keys and secrets

**User keys never sit in browser storage.**

- Remove the `localStorage` burner (`useBurnerWallet`, storage key `backtake-burner`).
- Default wallet becomes a **Privy embedded Solana wallet**, created at sign-in. The installed
  `@privy-io/react-auth` 3.52.2 exports `useCreateWallet`, `useSignTransaction` and
  `useSignAndSendTransaction` from its Solana entry (checked in the package's type definitions).
  Privy holds the key; the app asks it to sign. How Privy protects the key is Privy's model
  (per their docs; not verified here).
- Extension wallets (Phantom, Solflare, Backpack) stay as they are.

**Server keys only in backend env, never in `apps/web`.**

| Secret | Moves to |
|---|---|
| `COINGECKO_API_KEY`, `SPONSOR_SECRET`, `PRIVY_APP_SECRET`, `REVIEW_TOKEN`, `ADMIN_X_HANDLES`, `ADMIN_X_IDS` | `services/api/.env` |
| Alchemy RPC URL | `services/api/.env` as `RPC_URL` (no `NEXT_PUBLIC_`); the browser uses `/rpc` on the API, which forwards and rate limits |
| Curator, resolver keypairs (`keys/`) | `CURATOR_KEY` / `RESOLVER_KEY` in `services/keeper/.env` name a keypair file in `KEYS_DIR` (default `keys/`, gitignored) |
| DB passwords | `infra/.env`, read by docker compose and by each service |

All `.env*` files stay gitignored (already the case), each service ships a `.env.example`, and
`apps/web/.env.local` keeps `API_URL`, `NEXT_PUBLIC_API_WS_URL` and `NEXT_PUBLIC_PRIVY_APP_ID`.
For production: a secret manager (Doppler, 1Password, or the cloud provider's) instead of files.

Note: the Alchemy key has already shipped in the browser bundle, so it should be rotated.

## 7. Repo layout and tooling

```
apps/web            Next.js frontend
services/api        Bun + Hono
services/indexer    Bun
services/projector  Bun
services/keeper     Bun
packages/shared     IDL, types, price math, the ChainEvent contract, API response types
packages/db         Postgres and ClickHouse migrations (plain SQL), clients for Postgres (Bun SQL),
                    ClickHouse, Valkey (Bun Redis) and Redpanda (kafkajs), cache and rate-limit helpers
packages/chain      read-only chain access shared by indexer and projector
infra/              docker-compose.yml for OrbStack: postgres, clickhouse, valkey, redpanda
programs/           unchanged
```

Bun replaces pnpm as package manager, workspace tool, script runner and test runner
(`bun install`, `bun run`, `bun test`). `pnpm-lock.yaml` is replaced by `bun.lock`.

Local: `docker compose -f infra/docker-compose.yml up -d` under OrbStack, then
`bun run dev` starts web, api, indexer and projector. The keeper is separate (`bun run dev:keeper`)
because it sends transactions: run it locally only when no deployed keeper is acting on the same
markets.

## 8. Scaling limits that are not ours to fix

- **One market is one account.** Every trade on a market writes the same pm-AMM market account,
  so Solana runs them one after another. A very hot market is bounded by Solana's per-account
  write limits, whatever the backend does. Many markets scale in parallel. Measured: a pm-AMM swap
  uses about 530k compute units (median of 30 devnet swaps); with Solana's 12M CU per writable
  account per block, that is about 22 swaps per block, roughly 55 per second on one market.

  **Decision (2026-12-05): keep pm-AMM as it is (Option A).** It is free, fine at our scale, and
  pm-AMM is the core of the pm-AMM bounty entry. **For mainnet, or if one market gets busier than
  about 55 trades a second, plan to move to Option B:** an off-chain order book with on-chain
  settlement (Polymarket's model). Orders are matched on our server and only the fills settle on
  chain, so one market is no longer limited by one account. Its costs: users must trust our
  server to match fairly, it is a large build, and it drops pm-AMM as the trading engine.
  Considered and not chosen: Archer-style per-maker order books (they help market makers, not
  takers, and we have no market makers), and netting matched Yes and No orders in front of the AMM
  (a possible middle step before Option B).
- **Liquidity comes from the pre-market, so nobody has to make markets.** Backers' and faders'
  orders fill the bet vault, and up to half becomes the AMM's liquidity at launch. **Decision
  (2026-12-05):** keep the pre-market for every market, with lengths from 10 minutes to 7 days.
  Instant markets (pm-AMM `createMarket` with a chosen starting price and a first deposit) are left
  for after the hackathon: someone, the creator or a house seed, must put up the liquidity and can
  lose part of it, and a plain market has no void refund. Later options, cheapest first: a small
  house seed per market via `depositLiquidity`, open liquidity provision with rewards on busy
  markets, and professional market makers once volume justifies them.
- **RPC**: indexing at mainnet scale needs a streaming provider (Yellowstone gRPC, Helius
  webhooks); public RPC websockets drop messages. The indexer backfills from its cursor on every
  start, so a dropped message is recovered, only late.

## 9. Order of work

1. `infra/` compose, Bun workspace, `services/api` with the existing API routes moved over and all
   secrets out of `apps/web`; RPC proxy; rotate the Alchemy key.
2. Postgres schema; migrate the JSON stores; `x_posts` snapshots (answers "what if the post is
   deleted").
3. Privy embedded wallets; remove the burner.
4. Indexer, Redpanda, projector, ClickHouse; activity, charts, portfolio and volume served from
   them (also removes the 200-signature cap).
5. Valkey caches, rate limits and WebSocket live prices.
6. Keeper jobs on Postgres.

## 10. What is built, and what is still open

Built and running locally (all against devnet): `infra/` stack on OrbStack, `services/api`,
`services/indexer`, `services/projector`, `services/keeper` on Postgres and Valkey, Privy embedded
wallets, web pages reading markets, activity and cash flows from the API with WebSocket updates.
On top of that: a Connect wallet dialog (browser wallets, or a Privy wallet created with X),
creator scorecards and the leaderboard from ClickHouse, and in-app "You won, claim it" popups.

Open:
- Rotate the Alchemy key (it shipped in the browser bundle before the split).
- The Privy embedded wallet signing path is untested (needs a real X login).
- A fresh trade arriving while the indexer polls has not been observed end to end.
- Yes price after an older trade is unknown (pm-AMM keeps no reserve history), so chance history
  before the indexer ran is partial.
- Not decoded: Yes-to-No swaps, pm-AMM called through another program, plain SPL
  transfers of shares.
- Not built: dead-letter topic, finalized-only accounting, ClickHouse aggregate views, candle store.
- `next build` fails on `/create` (a Suspense boundary issue that predates this work); `next dev` works.

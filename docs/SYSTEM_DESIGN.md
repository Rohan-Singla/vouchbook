# Vouchbook: backend system design

Status: built locally, 2026-12-05; order book added 2026-12-06 on branch `orderbook` (devnet; see
section 10 for what is still open). Companion to `ARCHITECTURE.md` (which covers the programs and
the market lifecycle) and `docs/ORDERBOOK.md` (the exchange design). This document covers where data lives, how it moves, and how the backend is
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
- **Money** (`vouch_exchange`): the mUSDC vault, each trader's exchange balance, each market's
  pairs and fee pot, Yes/No share balances per position, and how much of each signed order has
  filled.
- **Resolution**: observed value, outcome, evidence hash and evidence URI.

Off chain, everything else: who the user is, the review queue, comments, X post snapshots, news,
prices for charts, trade history, aggregates, caches, and the order books. Resting orders are
signed messages in the matcher and Postgres; they move money only when a match settles on chain,
and the program checks every settlement against the user's signature.

What we do **not** add on chain: comments, likes, profiles, watchlists, chance history, volume
counters. Each would cost a transaction and rent for data nobody needs to verify.

## 3. Components

```
                 ┌──────────────┐  deposit / withdraw / redeem txs (orders are signed messages)
   browser ────▶ │  apps/web    │─────────────────────────────────────────────┐
                 │ Next.js, UI  │  REST + WebSocket                           ▼
                 └──────┬───────┘                                        Solana RPC
                        ▼                                                 ▲      │
                 ┌──────────────┐ /api/exchange/* ┌────────────────┐ settle_match │
                 │ services/api │───────────────▶ │services/matcher│──────┘      │
                 │ Bun + Hono   │                 │ books, auction,│             │
                 └──┬───────┬───┘                 │ settle queue   │             │
                    │       │                     └───────┬────────┘             │
                    │       │   reads   ┌───────────┐     │ book updates         │
                    │       │  ───────▶ │  Valkey   │◀────┘                      │
                    │       │           │ (Redis)   │ cache, limits, pub/sub     │
                    │       │           └─────▲─────┘                            │
          writes    │       │ analytics reads │ live updates                     │ logs / txs
                    ▼       ▼                 │                                  ▼
              ┌─────────┐ ┌────────────┐ ┌────┴───────┐                 ┌────────────────┐
              │Postgres │ │ ClickHouse │◀│  Redpanda  │◀────────────────│services/indexer│
              │  OLTP   │ │ analytics  │ │(Kafka API) │                 │ chain → events │
              └────▲────┘ └────────────┘ └─────┬──────┘                 └────────────────┘
                   │      projector consumer   │
                   └───────────────────────────┘
              ┌────────────────┐
              │services/keeper │ jobs in Postgres, opens / observes / resolves markets
              └────────────────┘
```

| Service | Runtime | Job |
|---|---|---|
| `apps/web` | Next.js (frontend only) | Pages and components. No secrets except public IDs (Privy app ID). Talks only to `services/api` and to the user's wallet. |
| `services/api` | Bun + Hono | REST and WebSocket API, auth (Privy session verification), validation, rate limits, CoinGecko and X proxies, RPC proxy, faucet top-ups. Stateless; run N copies. |
| `services/matcher` | Bun | Internal only (`127.0.0.1:4100`, reached through the API). Verifies signed orders, keeps one in-memory book per market, runs the opening auction, and settles every match on chain with `settle_match`. Postgres holds its orders and fills, so it rebuilds on restart. One instance. |
| `services/indexer` | Bun | Follows each market's exchange account, decodes the exchange's events (matches, redeems, creator fee claims, open, resolve), publishes typed events to Redpanda. The only service that reads chain history. |
| `services/projector` | Bun | Consumes events, upserts current state into Postgres, publishes live updates to Valkey. |
| `services/keeper` | Bun | Today's keeper, with its state moved to Postgres and Valkey so it survives restarts and can run as more than one instance. |
| ClickHouse | | Consumes the same events straight from Redpanda (Kafka table engine), no code of ours in between. |

### Rust or Node

**Bun + TypeScript for everything off chain.** Reasons:

- The chain clients we depend on are TypeScript: the Anchor client and our generated
  `take_registry` and `vouch_exchange` types in `packages/shared`. The order text
  (`orderMessage`) is shared by the browser, the matcher and the keeper, and must stay
  byte-identical to the program's `order_message`.
- The matcher is in the trade's hot path, but its work per order is a signature check, one chain
  read of the trader's balance and an in-memory match. Settlement speed is bounded by Solana
  confirmations, not by our CPU. Our servers do I/O (RPC, Postgres, ClickHouse, Valkey), where
  Rust's CPU advantage buys little.
- One language across web, API, keeper and shared types means one set of types for an event from
  the indexer to the UI.

Where Rust would earn its place later: an indexer on mainnet consuming a Yellowstone gRPC stream
at full Solana throughput. The indexer is deliberately its own service behind the Redpanda topic,
so it can be rewritten in Rust without touching anything downstream.

Every service, the matcher included, runs under Bun's runtime with `@anchor-lang/core`.

## 4. Where each piece of data lives

### Postgres: the source of truth for app state

Transactional, relational, needs constraints and point lookups.

| Table | Holds | Today |
|---|---|---|
| `users` | Privy user id, X id and handle, wallet pubkeys, role (admin) | Privy session only |
| `submissions` | Proposed markets, review state, edits, reviewer, reason, `take_id` once opened | `submissions.json` |
| `x_posts` | Snapshot of the post a market is on: id, author, text, media URLs, created_at, fetched_at, `deleted_at` | fetched live; a deleted post loses its text |
| `markets` | One row per market: id, kind, terms (copied from chain), phase, current Yes price, the exchange market account, volume, open interest, resolution. Projection of chain state plus our metadata (featured, hidden) | read from chain per page view |
| `positions` | Current holdings per (wallet, market): pre-market stake per side, Yes/No shares, cost basis, realised P&L | computed in the browser from 200 signatures |
| `book_markets` | Per market, for the matcher: exchange account, creator's minimum, auction and trading end, matcher phase (`auction`, `live`, `refunded`, `closed`), clearing price, auction pairs | new with the order book |
| `orders` | Every signed order: owner, nonce, market, side, outcome, limit, size, filled, expiry, signature, status | new with the order book |
| `fills` | Every match: taker and maker orders, kind (normal, mint, merge), size, Yes price, auction or live, `pending` / `settled` / `failed`, transaction | new with the order book |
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
| `market_events` | Every auction fill (`order`), live buy and sell, claim (redeem or creator fee), launch, resolve and void: signature, slot, time, market, wallet, side, back/fade, mUSDC, shares, Yes price. Each settled match is two rows, one per wallet | Activity tab (`/api/activity`), per-wallet cash flows (`/api/flows`), volume |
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
- **Pub/sub**: `market:{id}` and `markets` channels, plus a `:book` channel the matcher publishes
  order-book snapshots on (at most four a second per market). The API's WebSocket handler
  subscribes and pushes price, trade and book updates to the browser, replacing polling.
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

0. Once per wallet: `deposit` moves mUSDC into the exchange vault (a transaction).
1. The browser builds the order text (`orderMessage`: market, side, outcome, size, limit, nonce,
   expiry), the wallet signs it as a message, and it goes to `POST /api/exchange/orders`, which the
   API forwards to the matcher. No transaction, no network fee.
2. The matcher verifies the signature, checks the trader's exchange balance (or shares, for a
   sell) on chain net of their open orders and unsettled matches, then matches synchronously,
   records the order and its fills in Postgres, and publishes the new book on Valkey.
3. The settlement queue sends each match as one `settle_match` transaction signed by the operator,
   with an Ed25519 instruction carrying the signature of any order on its first fill, and marks the
   fill `settled`. After a restart, `pending` fills are resumed from Postgres.
4. Indexer sees the confirmed transaction and publishes the `OrderMatched` event as two chain
   events, one per wallet (amount, shares, Yes price, fee included).
5. ClickHouse ingests them into `market_events`. Projector updates `markets` (price, volume) and
   `positions` in Postgres in one transaction, guarded by `slot >= last_slot` so a replayed or
   out-of-order event cannot move state backwards, then writes the Valkey snapshot and publishes
   on `market:{id}`.
6. Every open market page gets the new price over WebSocket.

### The opening auction

During the pre-market the matcher takes buys only and rests them; nothing settles. Three seconds
after the pre-market ends it computes the one Yes price that matches the most shares. If nothing
crosses, or the matched volume is below the creator's minimum, it cancels every order and marks the
market `refunded` in `book_markets`; the keeper then closes the take in the registry. Otherwise
every match settles at that price as a mint, the matcher waits for the queue to drain, calls
`open_live`, and the market trades continuously. At the trading end it marks the market `closed`
and cancels open orders.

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
| Exchange operator keypair | `OPERATOR_KEY` in `services/matcher/.env` names a keypair file in `KEYS_DIR`; it must be the exchange config's operator (the curator key on devnet) |
| House market maker keypair | `MM_KEY` (default `house`) in `KEYS_DIR`, read by `services/matcher/src/mm.ts` |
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
services/matcher    Bun: order books, opening auction, settlement queue, house market maker
packages/shared     IDLs, types, price math, the order format, the ChainEvent contract, API response types
packages/db         Postgres and ClickHouse migrations (plain SQL), clients for Postgres (Bun SQL),
                    ClickHouse, Valkey (Bun Redis) and Redpanda (kafkajs), cache and rate-limit helpers
packages/chain      chain access shared by the services: readers, Ed25519 order proofs
infra/              docker-compose.yml for OrbStack: postgres, clickhouse, valkey, redpanda
programs/           take_registry, vouch_exchange
```

Bun replaces pnpm as package manager, workspace tool, script runner and test runner
(`bun install`, `bun run`, `bun test`). `pnpm-lock.yaml` is replaced by `bun.lock`.

Local: `docker compose -f infra/docker-compose.yml up -d` under OrbStack, then
`bun run dev` starts web, api, matcher, indexer, projector and keeper. Start the house market
maker with `bun --filter @backtake/matcher mm`.

## 8. Scaling limits

- **Matching is off chain; settlement is one transaction per match.** `settle_match` measured 60k
  to 72k compute units on devnet (take #31). It writes only the two traders, their positions,
  their fill records and the market account, and only reads the exchange config, so different
  markets settle in parallel. On one market, settlements serialise on the market account: with
  Solana's 12M CU per writable account per block, that is about 165 settlements per block, against
  about 22 pm-AMM swaps (about 530k CU each) before.
- **The matcher keeps a settlement queue per market.** Each market's matches go out in order,
  one confirmation at a time, while different markets settle side by side. Within one market the
  wait for each confirmation is the bound today; sending several before confirming, or several
  matches per transaction, is the next step if volume needs it.
- **The operator is trusted for liveness, not for funds.** It can delay, skip or reorder orders.
  It cannot settle an order nobody signed, at a worse price than signed, or beyond its size, and a
  user can cancel on chain (`cancel_order`) and withdraw at any time.
- **Liquidity: the pre-market opens the book, and a house bot keeps it quoted.** **Decision
  (2026-12-05), kept:** every market has a pre-market, 10 minutes to 7 days. Its opening auction
  sets the first price and creates the first pairs. On devnet a house market maker
  (`services/matcher/src/mm.ts`) quotes both sides of every live market. Later: outside market
  makers once volume justifies them.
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
7. Order-book exchange (`vouch_exchange`, `services/matcher`) in place of pm-AMM.

## 10. What is built, and what is still open

Built and running locally (all against devnet): `infra/` stack on OrbStack, `services/api`,
`services/matcher`, `services/indexer`, `services/projector`, `services/keeper` on Postgres and
Valkey, the `vouch_exchange` program, Privy embedded
wallets, web pages reading markets, activity and cash flows from the API with WebSocket updates.
On top of that: a Connect wallet dialog (browser wallets, or a Privy wallet created with X),
creator scorecards and the leaderboard from ClickHouse, and in-app "You won, claim it" popups.

Open:
- Rotate the Alchemy key (it shipped in the browser bundle before the split).
- The Privy embedded wallet signing path is untested (needs a real X login).
- A fresh trade arriving while the indexer polls has not been observed end to end.
- Not decoded: deposits, withdrawals and on-chain cancels (they move no shares).
- The matcher runs as one instance (see section 8); a restart resumes unsettled matches from
  Postgres.
- Not built: dead-letter topic, finalized-only accounting, ClickHouse aggregate views, candle store.

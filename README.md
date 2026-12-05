# Vouchbook

**Creators make price calls on X. Here they have to stand behind them.**

Vouchbook turns a creator's call ("SOL closes above $70 on Friday", "WIF reclaims 14 cents
before the hour is out") into a Yes/No prediction market with a deadline and a named price source.
The creator puts money on their own call. Followers **back** them (agree) or **fade** them
(disagree). After a short pre-market, the pool becomes a live pm-AMM market anyone can trade until
the deadline. CoinGecko price data resolves it, and the market keeps a permanent receipt: who
called it, who took each side, and what happened.

Built on **Solana devnet** for the Solana Perps and Prediction Markets hackathon (main track and the
pm-AMM bounty) and the CoinGecko Long Tail hackathon. Everything uses play money.

## Words we use

| Term | Meaning |
|---|---|
| **Back** / **Fade** | Buy the creator's side / buy the other side |
| **Yes** / **No** | The two outcomes. "Will SOL be above $66 on Dec 5, 7:04 AM?" resolves Yes only if the price is strictly above the line |
| **Price line** | The level in the question ($66) |
| **Pre-market** | The first phase. Early orders on both sides set the opening odds. If they miss the creator's minimum (10 to 500 mUSDC) or one side gets no orders, everyone is refunded |
| **Live** | The pm-AMM market is open; buy or sell Yes and No shares at the current price |
| **Resolving** | Trading has stopped and the resolution price is being measured |
| **Resolved** | The outcome is recorded on-chain; winners claim |
| **Chance** | The current probability that the creator is right. A share costs that many cents (29% = 29¢) and pays 1 mUSDC if it wins |
| **Volume** | mUSDC put into the market's pre-market |
| **mUSDC** | pm-AMM's devnet test dollar. It has no value |

## Try it

Press **Connect wallet** in the header. Pick Phantom, Solflare or Backpack (set to devnet), or, with
no wallet installed, **Create a wallet with X**: signing in with X through Privy sets up a devnet
wallet whose key Privy holds, never this site or your browser. Either way, **Get test funds** in the
wallet menu sends 1,000 mUSDC from the pm-AMM faucet plus a little SOL for fees.

1. Click **Start trading**, or pick a market on `/markets`. **Pre-market** markets take early
   orders; **Live** markets trade.
2. Choose **Back** or **Fade**, enter an amount, and confirm.
3. Watch the odds move. After the deadline the market resolves on its own.
4. If your side won, collect it. When a market you hold resolves, a "You won" popup appears and the
   header shows how much is waiting, with **Claim** per market or **Claim all** (pm-AMM only pays
   the owner's signature, so nobody can claim for you). The built-in X wallet also collects on its
   own within a minute while the site is open. The market page turns into a receipt you can share
   on X.

### Create a market

`/create` turns a creator's own X post into a market. You sign in with X first (through Privy), and
**only the post's author can list it**: people post jokes and offhand takes, and nobody should be
able to turn someone else's into a call they never stood behind. Then:

1. Paste the post link. The post and its author are read through X's public embed data.
2. Pick the market type (see below).
3. Pick the token with CoinGecko's on-chain search. Only coins CoinGecko lists can be used (this
   keeps out copycat tokens with the same ticker), and pools under $50k of liquidity are refused
   ($500k for hit markets).
4. Set the line, which side the creator takes, the deadline, how long the pre-market lasts, the
   minimum it must collect to go live, and how long the resolution average is.
5. An admin approves or rejects it at `/admin`, and the keeper opens approved markets on-chain
   within a minute, so the curator key never leaves the keeper.

#### Market types

| Type | Yes when | Data |
| -- | -- | -- |
| Above / below | the mean of the last N one-minute closes is above the line (or below, if the creator says No) | pool OHLCV |
| Up or down | an Above market whose line is the price when the request is made | pool OHLCV |
| Price range | that mean lands strictly between two lines | pool OHLCV |
| Hit price / Drop to | any one-minute high (low) from the end of the pre-market to the deadline goes past the line | pool OHLCV |
| Outperforms | coin A's price change from the end of the pre-market to the deadline beats coin B's | `/coins/{id}/market_chart/range` |
| Fear & Greed | CoinGecko's index for a UTC day is above a level (1 to 99); the deadline is 00:00 UTC after that day | `/global/fear_and_greed_chart` |

The type is stored on chain as a comparator (`Above`, `Below`, `Between { upper }`) plus a price
source (`CoinGeckoOnchainOhlcv`, `CoinGeckoOnchainHigh`, `CoinGeckoOnchainLow`,
`CoinGeckoRelative`, `CoinGeckoFearGreed`), and both are part of the terms hash. Hit markets keep
trading after the line is crossed (the result is known early); that is disclosed on the market.
Outperforms waits five minutes after the deadline for CoinGecko's prices to settle.

Every market therefore shows **confirmed by the creator**. Without Privy configured (local
development only) there is no sign-in, and the author check is skipped.

### Admin dashboard

`/admin` is for the people who review requests. Admins log in with an X account listed in
`ADMIN_X_IDS` (or `ADMIN_X_HANDLES` when no ids are set), or with the review token. An Admin link appears in the header only for them.

- **Overview**: requests waiting and how long the oldest has waited, markets open, pre-market
  volume, the curator wallet's SOL, approval rate, and a **Needs attention** list: the keeper has
  not checked in for 90 seconds, the curator wallet is under 0.5 SOL, a market's pre-market ended
  but it has not opened, a deadline passed 10 minutes ago without a result, a request failed to
  open, or a request whose pre-market no longer fits before its deadline.
- **Queue**: each request with the X post, who asked (the creator, verified with X), and live checks: pool liquidity, the current price against the line, and when the
  pre-market would end if approved now. **Edit first** corrects the quote, the price line or the
  pre-market length before approving. Rejecting needs a reason (one-click presets or your own),
  which the requester sees.
- **Markets**: every market on chain with its status, pre-market orders on each side, deadline
  and result, and two actions, each with a reason shown on the market:
  - **Hide** takes it out of the listings. It stays on chain, tradable by link, and resolves by its
    rules. **Unhide** puts it back.
  - **Cancel**, only during the pre-market (the registry refuses it later). The keeper closes the
    market on chain as Cancelled, it never opens for trading, and every pre-market order is refunded
    in full once the pre-market ends.
- **Decided**: who approved or rejected each request, when, and what they changed.

The keeper writes a heartbeat to Postgres on every pass, so "Keeper online" means it ran in the
last 90 seconds.

### The market page

- **Chance** and **price** charts. The chance chart is the odds the creator is right over time:
  the order split during the pre-market, then each trade's price with the 2% fee taken out.
  Fear & Greed markets show the index for the last 30 days; Outperforms shows each coin's move.
- **Odds**: both sides as a price in dollars ($0.62, a winning share pays $1), a chance (62%) and a
  decimal payout (1.61x, what every 1 staked returns if right), and what 10 mUSDC pays if right.
  **Show odds as** sits here and on `/markets`.
- **News**: CoinGecko headlines for the market's coin (both coins for Outperforms, general crypto
  news for Fear & Greed), newest first, last three days only.
- **Discussion**: comments from X-logged-in users, mixed with the market's orders and trades.
- Tabs at the bottom: **Activity** (every order, trade, redeem, claim and refund, decoded from the
  market's pm-AMM transactions on chain), **Your position** (with **Sell** for live shares),
  **Your history**, and **Pre-market orders**.
- **Related markets** on the same token or from the same creator.
- A star to add it to your **watchlist**, and **Share** links: on the market, after every order or
  trade, after collecting winnings, and on the receipt. Approved requests get one on `/create`.
- **Show odds as** switches every price on the site between dollars, chance and decimal payout.
  Watchlist and odds format are saved in your browser.
- `/markets` filters by status (open, pre-market, live, closed, resolved, watchlist) and by token,
  and sorts by featured, trending, volume, newest or ending soon.

### Other pages

- `/creator/<handle>`: the creator's scorecard (calls listed, hit rate, the odds the market gave
  them, what their backers and their faders won or lost), their reach on X (followers, posts,
  recent likes, from X's public embed data, which is unofficial and best effort), and every market
  listed for them.
- `/portfolio`: your positions, cost, value and P&L, from your wallet's indexed on-chain
  transactions, so it is the same in any browser.
- `/leaderboard`: creators by calls they got right, with hit rate and what backers and faders won;
  traders by P&L on finished markets. Both come from the indexed trade history in ClickHouse.
  Void markets are left out.
- Market cards and market pages show who made the call (avatar, followers, hit rate). Times are
  shown in your own timezone with AM/PM. Light and dark themes.

## How a market works

```
pre-market ─────────> live ─────────────────> resolving ─────────────> resolved
early orders on       pool seeds a pm-AMM     trading stopped; the     outcome recorded,
both sides set        market; anyone buys     mean of 1-minute         winners claim
the opening odds      or sells Yes/No shares  closes is the price
```

1. **Terms first.** Before anyone trades, the market's terms (token, CoinGecko pool, price line,
   deadline, resolution rule), the source post and the creator's exact words are written to our
   `take_registry` program, together with a sha256 of the canonical terms. Editing or deleting the
   post changes nothing. The market page recomputes the hash in your browser and shows whether it
   matches.
2. **Pre-market.** A pm-AMM **bet vault** collects early orders on both sides, and they set the
   opening odds. These are positions recorded on-chain, not tokens; they are claimed after the
   market resolves. If the total misses the creator's minimum or one side has no orders, everyone is
   refunded.
3. **Live.** When the pre-market ends, the keeper launches the vault. Up to half the pool becomes
   AMM liquidity, capped at the favourite side's share so a winning pre-market order never gets back
   less than it put in; the rest is held back. Anyone can then buy or sell **Yes and No shares**,
   which are SPL tokens in your wallet (pm-AMM gives them Metaplex names). Each trade pays a 2% fee,
   split by pm-AMM between its protocol and the market authority, which for a bet vault is the
   vault itself.
4. **Resolving.** Trading stops when the resolution window opens, so nobody can trade while
   already knowing part of the price. After the deadline the resolver reads the pool's 1-minute
   candles from the CoinGecko API, records the price, the evidence URL and a hash of the raw
   response on-chain, and the registry program works out Yes or No from the recorded price.
5. **Resolved.** Pre-market winners split the vault's payout pool in proportion to what they put
   in; each winning share pays 1 mUSDC. The market page becomes a receipt: resolution price, a
   CALLED IT or MISSED stamp, evidence link, and a share card that unfurls on X.

## What is on-chain

| Piece | Program | Ours? |
|---|---|---|
| Pre-market orders, odds, live AMM, payouts, refunds, void | [pm-AMM](https://github.com/sparkfun-labs/pm-amm) `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (bet vaults) | no, integrated |
| Terms, source post, creator quote, resolution evidence | `take_registry` `6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb` | yes (Anchor 1.2, sBPF v3) |

`take_registry` instructions:

| Instruction | Signer | Does |
|---|---|---|
| `init_config` / `set_roles` | admin | sets the curator and resolver keys |
| `register_take` | curator | records terms, post, quote and the linked bet vault (must be owned by pm-AMM) |
| `confirm_take` | creator wallet | flips a take from "quoted" to "creator confirmed" |
| `record_resolution` | resolver | stores the observed price and evidence; the program derives the outcome |
| `close_without_outcome` | curator | marks a take refunded, void or cancelled, each only in its valid window |

Prices are stored as `mantissa × 10^expo`, so a BONK price line of $0.000002 compares exactly.

## Why CoinGecko

Creators on X mostly call long-tail tokens, not just SOL and BTC. CoinGecko's on-chain DEX data
covers any token with a pool, so a market can be "$TOKEN above X" for tokens that no oracle lists.
We use it in four places:

- **Resolution:** `/onchain/networks/{network}/pools/{pool}/ohlcv/minute`. The rule is the mean of
  the one-minute closes over the resolution window (1, 5, 10 or 15 minutes) ending at the deadline, so a single trade at the deadline cannot flip the
  outcome. A minute with no trades carries the previous close.
- **Listing guard:** token search keeps only coins CoinGecko lists (`coingecko_coin_id`), and a
  market is refused if its pool has under $50k of liquidity ($500k for Hit and Drop-to markets).
- **Price charts:** the market page charts the pool price (2H, 12H, 3D, 30D, with a hover readout) against the price line, and every market card shows the current price, 24h change and a sparkline. Pool name, DEX, liquidity and volume come from the same API.
- **Evidence:** the public GeckoTerminal URL for the exact candles used, plus a hash of the raw
  response, recorded on-chain.

We do not resolve on the aggregated `/coins/{id}/market_chart/range` endpoint: 1-minute data there
is Enterprise-only and CoinGecko documents that values may be revised for up to 2 days. The API key
stays server-side (keeper and `services/api`) and never reaches the browser.

## Trust model, stated plainly

The resolver is a disclosed signing key run by the keeper. It cannot record a price and an outcome
that disagree, because the program computes the outcome, and it publishes the evidence URL and
hash. It is still trusted to report the price honestly. If it never resolves, the bet vault's void
path refunds every pre-market order pro-rata after a grace period. Outside traders holding only one side get nothing
from a void; the UI says so.

## Repo

```
programs/take_registry/   Anchor program (Rust)
apps/web/                 Next.js 16 app: pages and wallet signing only, no server secrets
apps/docs/                product docs site (Fumadocs), `bun run docs`, on :3001
services/api/             Bun + Hono HTTP and WebSocket API; every server secret lives here
services/indexer/         decodes pm-AMM transactions into events on Redpanda
services/projector/       applies events to Postgres, refreshes market rows from chain, publishes live updates
services/keeper/          opens, launches, resolves and settles markets; take:new CLI; CoinGecko adapter
packages/shared/          program IDs, exact price encoding, canonical terms hash, IDL, event types
packages/chain/           chain readers shared by the services
packages/db/              Postgres, ClickHouse, Valkey and Kafka clients, migrations
infra/                    docker-compose for the local data stack
spikes/bet-vault/         the first end-to-end devnet run of a bet vault (exploration code)
ARCHITECTURE.md           programs, market lifecycle, and the decisions behind them
docs/SYSTEM_DESIGN.md     backend design: what lives on chain, in Postgres, ClickHouse, Valkey and Redpanda
docs/TESTING.md           hands-on test guide with what to expect at each step
docs/DEPLOY.md            deploying for $0: Vercel for the web and docs, one Oracle free VM for the rest
brand.md                  design brief: palette, type, do and don't
```

## Run it locally

Requirements: Bun 1.3+, Docker (we use OrbStack), and for the program only, Anchor 1.2.2 and
Agave 4.4.2.

```bash
bun install
bun run infra:up       # Postgres, ClickHouse, Valkey, Redpanda (infra/docker-compose.yml)
bun run migrate        # create the Postgres and ClickHouse tables
bun run dev            # api, indexer, projector, keeper and web together
```

The web app is on http://localhost:3000 and the API on http://localhost:4000. The product docs
(`bun run docs`) are on http://localhost:3001/docs. Each piece also runs
on its own: `bun run api`, `bun run indexer`, `bun run projector`, `bun run keeper`, `bun run web`.
`infra:up` assumes a Docker context named `orbstack`; edit the script for another Docker.

### Environment

Every `.env` file is gitignored; copy the `.env.example` next to it. The browser never sees a
secret: `apps/web` only knows where the API is, and the API proxies Solana RPC calls (`/rpc`) so
the RPC key stays on the server too.

`services/api/.env`

| Variable | Needed | What |
|---|---|---|
| `RPC_URL` / `WS_URL` | recommended | devnet RPC; a paid endpoint is better. Browsers reach it only through `/rpc` |
| `COINGECKO_API_KEY` | recommended | charts, pools, news and the create form |
| `SPONSOR_SECRET` | for "Get test funds" | JSON byte array of a devnet keypair that sends new wallets fee SOL |
| `REVIEW_TOKEN` | for `/admin` | long random token that also opens the admin dashboard |
| `PRIVY_APP_ID` / `PRIVY_APP_SECRET` | for X sign-in | Privy app with Twitter login, identity tokens and Solana embedded wallets on |
| `ADMIN_X_HANDLES` | optional | X accounts that may use `/admin`, comma separated, no `@` |
| `ADMIN_X_IDS` | optional | numeric X user ids allowed into `/admin`; when set, `ADMIN_X_HANDLES` is ignored |
| `DATABASE_URL`, `CLICKHOUSE_URL`, `REDIS_URL`, `KAFKA_BROKERS` | yes | the data stack; the example values match `infra/` |
| `TRUST_PROXY_HEADER` | behind a proxy | header whose last entry is the client IP (for rate limits); unset, the socket address is used |

`services/keeper/.env`

| Variable | Needed | What |
|---|---|---|
| `COINGECKO_API_KEY` | yes for Outperforms and Fear & Greed | Analyst key. Without it pool markets use the public GeckoTerminal host, with lower rate limits |
| `RPC_URL` | optional | devnet RPC; defaults to `https://api.devnet.solana.com` |
| `CURATOR_KEY` / `RESOLVER_KEY` | optional | keypair names under `keys/`; both default to `curator` |
| `DATABASE_URL` / `REDIS_URL` | yes | the review queue, job leases and caches |

`services/indexer/.env` and `services/projector/.env` need `RPC_URL`, `DATABASE_URL` and
`KAFKA_BROKERS` (the projector also `REDIS_URL`); see their examples for tuning.

`apps/web/.env.local`

| Variable | Needed | What |
|---|---|---|
| `API_URL` | yes | where `services/api` runs; `/api` and `/rpc` are forwarded there |
| `NEXT_PUBLIC_API_WS_URL` | yes | the API's WebSocket, for live odds, activity and "You won" popups |
| `NEXT_PUBLIC_PRIVY_APP_ID` | for X sign-in | the same Privy app id; without it only browser wallets work and `/create` has no sign-in |

Keypairs live in `keys/` (gitignored): `curator.json` must hold devnet SOL, since it creates bet
vaults (~0.05 SOL each) and registers takes.

### Keeper

```bash
bun run keeper
```

Every 15 seconds it opens approved markets from the review queue in Postgres and walks every open
market:

| State | Action |
|---|---|
| pre-market ended, both sides have orders | `launchBetVault` (must happen while more than 5 minutes of trading remain) |
| pre-market ended, cannot launch | mark the market refunded; everyone reclaims their orders |
| deadline + 90 s passed | read CoinGecko, `resolveBetVault`, `record_resolution`, `settleBetVault` |
| no usable price for 6 hours (20 for Fear & Greed) | mark the market voided; the bet vault refunds everyone after its grace period |

Every step is re-derived from chain state, so a crash or restart mid-step is safe. Each market is
leased to one keeper at a time, so two keepers can run side by side. Logs go to
`services/keeper/keeper.log`.

### Open a market from the command line

```bash
cd services/keeper && bun run take:new \
  --handle @someone --post https://x.com/someone/status/123 \
  --quote "SOL closes above 67.5 tomorrow" \
  --asset SOL --pool Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE --above 67.5 \
  --deadline 2026-12-06T00:00Z --challenge-mins 60
```

`--challenge-mins` is the pre-market length and `--above` the price line. Options: `--deadline +30m`
for relative deadlines, `--side no` when the creator's call is "below",
`--creator-wallet <pubkey>` to let the creator confirm the market, `--window-secs`, `--min-total`,
`--min-liquidity`. The CLI checks the pool's liquidity and refuses a timeline that leaves less than
six minutes of live trading.

Find a pool for any token through CoinGecko's on-chain search
(`/onchain/search/pools?query=<token>&network=solana`) and prefer the deepest one.

### Program

Devnet only accepts new deployments built for sBPF v3 (SIMD-0500), which needs Anchor 1.2.2 and
Agave 4.4.2. `scripts/toolchain.sh` puts both first on `PATH` for the current shell without touching
your global install.

```bash
source scripts/toolchain.sh
anchor build
cargo test -p take_registry --lib
bun run idl:sync       # copy the IDL and types into packages/shared
```

## Verified on devnet

- A full market with no manual steps: pre-market, launch 5 seconds after it ended, live trading,
  CoinGecko resolution (SOL 5-minute mean $66.48 against a $67 price line, so No), evidence
  recorded, payouts.
- Backing, fading and live trading clicked through the UI from fresh browser wallets, with no
  console errors.
- The refund path for a bet vault that cannot launch.
- Long-tail markets on WIF and on BONK at $0.000002.
- The create-market flow end to end: submit, review, keeper opens it on-chain.
- No horizontal overflow at a 390 px phone viewport.
- The split backend locally: 27 devnet markets indexed into Postgres with positions matching the
  chain, a replayed event stream changing nothing, live updates over the WebSocket, and pages
  loading with no RPC calls from the browser.

## Known limits

- Nothing is deployed yet; markets only progress while the keeper runs.
- Signing with the built-in X wallet (Privy) has not been tested end to end yet.
- "Confirmed by the creator" comes from the X login, not yet from the on-chain `confirm_take`.
- Creators do not earn a fee yet: pm-AMM's creator share of the trading fee goes to the bet vault.
- X data comes from undocumented public embed endpoints and can stop working without notice.
- Hit and Drop-to markets keep trading after the line is crossed, when the result is already
  known; the market page says so.
- Arbitrary natural-language calls are not supported, only the six market types above.
- One market handles about 55 trades a second (every trade writes the same pm-AMM account). We keep
  pm-AMM for now; for mainnet or a much busier market the plan is an off-chain order book with
  on-chain settlement. See `docs/SYSTEM_DESIGN.md` section 8.

Data by CoinGecko API.

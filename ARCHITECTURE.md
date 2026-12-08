# Vouchbook: architecture

Status: v3, 2026-12-05 (backend split out; see `docs/SYSTEM_DESIGN.md`). Targets: Solana "Perps and Prediction Markets" hackathon (main track and
the pm-AMM bounty), submissions close **Tue 2026-12-08, 4:00pm ET**; CoinGecko Long Tail, by
15 December 23:59 UTC. Devnet only.

The product was first called "Back the Take", and code identifiers still say `take` (the
`take_registry` program, `take:new`; market pages were `/take/<id>`, now `/m/<id>-<words>`). In the product and the docs a take is a
**market**.

## 1. Product in one paragraph

A creator posts a price call on X ("SOL closes above $70 on Friday"). Vouchbook turns it into a
Yes/No **market**: an explicit contract with a token, a CoinGecko pool, a price line, a deadline
and a resolution rule, linked to the original post. The creator can put money on their own call.
Followers **back** them (same side) or **fade** them (other side). Early orders in the
**pre-market** set the opening odds; when it ends, part of the pool becomes a live pm-AMM market
anyone can trade until trading ends. At the deadline a resolver reads the price, the market
**resolves**, winners claim, and the market keeps a permanent receipt: who called it, who backed
it, who faded it, and what happened.

## 2. Key decision: build on the pm-AMM bet vault

The pm-AMM program (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, same ID on devnet and
mainnet) ships a primitive called a **bet vault** that matches the back-or-fade model almost
exactly (source: `doc/bet-vault-v2.md` and `llms.txt` in `sparkfun-labs/pm-amm`, and the SDK's
instruction docs):

| Bet vault step | SDK call | Vouchbook meaning |
|---|---|---|
| create | `send.createBetVault({ name, commitDurationSecs, marketDurationSecs, minTotal, lpBps, resolver, voidGraceSecs })` | the keeper opens an approved market |
| commit | `send.betCommit(vault, "yes" \| "no", amount)` | a pre-market order: back or fade |
| launch | `send.launchBetVault(vault)` (authority or resolver) | pre-market ends, live market opens at the order-implied odds |
| trade | `send.swap(market, direction, amountRaw, minOutRaw)` | buy or sell Yes and No shares |
| resolve | `send.resolveBetVault(vault, side)` (resolver only, after market end) | resolver applies the published rule |
| settle | `send.settleBetVault(vault)` (permissionless) | freezes the payout pool |
| claim | `send.claimBet(vault)` / `send.claimWinnings(market)` | pre-market winners / share holders collect |
| refund | `send.refundBet(vault)` | missed the minimum, one side empty or odds out of range: everyone refunded 1:1 |
| void | `send.voidBetVault(vault)` (permissionless after grace) | resolver never showed up: pro-rata refund |

Why this over a custom escrow program:

- No payout Rust to write or audit in four days. The vault already handles payouts, the
  one-sided refund case and the "resolver disappeared" case.
- It makes us eligible for the **pm-AMM bounty**, which requires the pm-AMM to be core, not a side
  feature. Here it is the whole money layer.
- An AMM always quotes a price. An order book for a niche creator call would sit empty without
  market makers.
- At launch, at most `lpBps` (we use 50%) of the pool becomes AMM liquidity, capped at the
  favourite side's share. The SDK: "The cap is what guarantees a winner never receives less than
  they staked." Outside trading cannot hurt the people who took a side in the pre-market.

What a user holds:

- **Pre-market orders** are a position account in the vault, not a token. They cannot be sold;
  they are claimed after resolution, pro-rata within the winning side.
- **Live-market shares** are SPL tokens (one Yes mint and one No mint per market, with Metaplex
  metadata for wallet display). A winning share pays 1 mUSDC; `claimWinnings` burns both sides.
- Swaps pay a 2% fee: half to pm-AMM's protocol DAO, half to the market authority, which for a bet
  vault is the vault PDA, so it lands in the vault's collateral rather than with the creator.

Known limits we show in the UI:

- Beta on devnet with play money.
- About 55 trades a second per market: every trade is a pm-AMM swap writing the market's one pool
  account.
- X data comes from X's free public embed pages, not the paid X API, so it is rate limited and can
  come back empty.
- Outside traders holding one side get nothing if a vault is voided. Only pre-market orders are
  refunded.

## 3. System overview

```
  X post ──> /create (web) ──> review queue ──> /admin (human)  ──> keeper opens it on-chain
             X sign-in (Privy)  (Postgres)        approve/reject      createBetVault + register_take

 +---------------------- Solana devnet -------------------------------+
 |  pm-AMM program (bet vaults, markets, swaps)   <- not ours         |
 |  take_registry program (Anchor, Rust)          <- ours             |
 |    Take PDA: creator, post URL, quote, terms, terms_hash, vault,   |
 |              resolution { observed price, evidence URL + hash }    |
 +------^---------------^-------------------------------^------------+
        |               |                               |
   user txs       indexer reads              keeper: launch / resolve / settle
   (signed in     pm-AMM txs  ──> Redpanda ──> projector ──> Postgres, Valkey
   the browser)                         └──> ClickHouse (trade history)
        |                                               |
 +------+---------------------+   +---------------------+-------------+
 |  web (Next.js)             |   |  api (Bun + Hono)                  |
 |  pages, trade panel,       |<--|  REST + WebSocket, /rpc proxy,     |
 |  wallet connect (Privy or  |   |  every server secret, CoinGecko    |
 |  Phantom, Solflare, ...)   |   |  and X reads, review queue         |
 +----------------------------+   +------------------------------------+
```

`docs/SYSTEM_DESIGN.md` covers the backend in detail: what is stored where and why.

## 4. Components

### 4.1 `programs/take_registry` (Anchor, Rust)

A small program whose job is accountability: terms are written on-chain **before** the pre-market
opens, and the resolution evidence is written next to them. The chain is the source of truth for
every market; Postgres keeps a copy the projector refreshes from it, for fast pages.

- `Config` PDA: `curator` (may open markets), `resolver` (may record outcomes).
- `Take` PDA (seed `["take", id]`): creator handle, post URL, quote, optional creator wallet,
  mode (`Quoted` or `Confirmed`), terms (asset, network, pool, comparator (`Above`, `Below`,
  `Between { upper }`), price line as `mantissa × 10^expo`, resolution window, price source
  (pool OHLCV close, pool high, pool low, CoinGecko relative prices, Fear & Greed), commit end, deadline, `terms_hash`), the
  linked bet vault, the creator's side, and the resolution.
- Instructions: `init_config` / `set_roles`, `register_take` (curator), `confirm_take` (creator
  wallet), `record_resolution` (resolver; the program derives the outcome from the price),
  `close_without_outcome` (refunded, void or cancelled, each only in its valid window).

Terms are immutable after `register_take`. Editing or deleting the X post changes nothing.

### 4.2 `services/keeper` (Node, TypeScript)

One long-running process holding the **curator** (bet vault authority) and **resolver** keys.
Every ~15s:

1. Cancels markets an admin pulled during their pre-market, then claims approved requests from the
   review queue in Postgres and opens them through `openTake`, the same code path as the
   `take:new` CLI, writing the result back.
2. Pre-market ended, not launched: launch if both sides have orders, the total meets the
   creator's minimum to go live and the odds are within 1% to 99%; otherwise mark the market refunded.
3. Deadline passed: read CoinGecko, `resolveBetVault`, `record_resolution`, `settleBetVault`.
4. No usable price for 6 hours (20 for Fear & Greed): mark it voided; the vault refunds everyone
   after its grace period.

Every step is re-derived from chain state, so a crash or restart mid-step is safe. Each market is
leased to one keeper at a time (`keeper_jobs`), so more than one keeper can run.

### 4.3 Price source: CoinGecko on-chain OHLCV

`/networks/solana/pools/{pool}/ohlcv/minute`, with the pool fixed in the terms. Rule: the mean of
the 1-minute closes over the resolution window (1, 5, 10 or 15 minutes) ending at the deadline; a
minute with no trades carries the previous close. Trading ends when the window opens. Evidence: the
public GeckoTerminal URL for the exact candles plus a hash of the raw response, both on-chain.

We do not resolve on the aggregated `/coins/{id}/market_chart/range` endpoint: 1-minute data there
is Enterprise only, and its docs say values "may be revised for up to 2 days". Coinbase candles and
Pyth were considered first; Pyth's Hermes needs an API key since 2026-08-26, and CoinGecko covers
long-tail tokens neither lists.

Long-tail safety: token search keeps only coins CoinGecko lists (`coingecko_coin_id`, which keeps
out copycat tokens with the same ticker), pools need at least $50k of liquidity ($500k for Hit and Drop-to markets), and resolution is
an average rather than one print. Screens with CoinGecko data carry "Data by CoinGecko API", and
the key stays server-side.

### 4.4 `apps/web` (Next.js 16 App Router, TypeScript)

- `/`: landing page with live stats and a featured market.
- `/markets`: market cards (creator, question, chance, price sparkline, Back and Fade prices),
  filtered by Pre-market, Live, Resolved and the browser's Watchlist; odds shown as cents, chance
  or decimal odds. Markets an admin hid are left out.
- `/m/<id>-<words>` (old `/take/<id>` redirects): the question, a chance-over-time chart and the price chart against the price line,
  an odds breakdown, the creator's quote, timeline, rules, tabs for activity / your position (with
  selling) / your history / pre-market orders, contract details with the terms hash re-checked in
  the browser, the trade panel, the creator panel and related markets. Becomes a receipt once
  resolved; OG image for X unfurls. Activity comes from the indexer, which decodes each pm-AMM
  instruction of the bet vault and market with the IDL, amounts from token balance changes.
- `/create`: anyone lists a public call from X. Requires an X login through Privy. A listing by
  the post's author is marked `by_creator` (shown as confirmed by the creator); any other shows the
  lister's handle. The reviewer keeps jokes and offhand posts out.
- `/admin`: the admin dashboard (X login on the `ADMIN_X_IDS` or `ADMIN_X_HANDLES` allowlist, or the review token;
  not indexed): needs-attention alerts, keeper heartbeat, curator balance, the review queue with live
  price and liquidity checks and edit-before-approve, every market, and an audit trail of decisions.
  `/review` redirects here.
- `/creator/[handle]`: the creator's scorecard (calls, hit rate, market confidence, what backers
  and faders won) and reach on X.
- `/portfolio` and `/leaderboard`: P&L from the indexed trade history (ClickHouse). Void markets
  are left out of scores.
- Claims: the header shows what the connected wallet can collect, and a "You won" popup appears
  when a market it holds resolves (WebSocket update). The built-in wallet also claims on its own
  once a minute (it signs without a prompt).
- Moderation (Postgres): hidden markets, and cancel requests the keeper carries out with
  `close_without_outcome(Cancelled)` during the pre-market.

Wallets: **Connect wallet** offers Phantom, Solflare and Backpack through Wallet Standard, or
**Create a wallet with X**, a Privy embedded Solana wallet whose key Privy holds (never the browser).
No secret ever reaches the browser: `/api` and `/rpc` go to `services/api`.

X data without a paid API: posts from `cdn.syndication.twimg.com/tweet-result`, profiles (followers,
posts, recent likes) from `syndication.twitter.com/srv/timeline-profile`. Both are undocumented and
best effort; the UI shows "n/a" when they return nothing.

## 5. Market lifecycle

```
Registered ──> Pre-market ──(pre-market ends)──+──> Live ──(trading ends)──> Resolving ──> Resolved
                                               |                                  |
                                               +──> Refunded (cannot launch)     +──> Voided (no valid price)
```

## 6. Repo layout

```
backtake/
  programs/take_registry/     Anchor program (Rust)
  apps/web/                   Next.js app (TS), no server secrets
  services/api/               HTTP + WebSocket API (Bun, Hono)
  services/indexer/           pm-AMM transactions -> events on Redpanda
  services/projector/         events -> Postgres, Valkey live updates
  services/keeper/            keeper loop, openTake, take:new CLI, CoinGecko adapter (TS)
  packages/shared/            program IDs, price encoding, canonical terms hash, IDL (TS)
  packages/chain/             chain readers shared by the services
  packages/db/                Postgres, ClickHouse, Valkey, Kafka clients and migrations
  infra/                      docker-compose for the local data stack
  spikes/bet-vault/           first end-to-end devnet run of a bet vault
```

## 7. Out of scope for the hackathon

Arbitrary natural-language markets, mainnet, on-chain oracle verification of
the resolution, and paying the fee split (creator, lister, platform, pre-market winners; see the
docs' Odds and payouts page). It needs a registry change to take a cut out of the vault, since
pm-AMM's market-authority share of the swap fee goes to the vault, plus an escrow the post's
author claims with X.

## 8. Open questions

- Whether submitting the same project to both hackathons is allowed (not yet checked against
  either official rules page).
- Where everything runs during judging: free tiers of managed hosts (web, API and workers, Postgres,
  Valkey, ClickHouse, Redpanda), not yet set up.

## 9. Verified on devnet

- **Bet vault lifecycle end to end** (`spikes/bet-vault/lifecycle.cjs`, vault
  `AfRWmgCyJ498cXUHxmK9o9V2UqFpdaPZZjCWqQZHFtd4`, 2026-12-04): the creator backed Yes with 30, a
  fader took No with 20, the vault launched at 60% Yes with 25 mUSDC as AMM liquidity, a trader
  bought Yes with 5 (price moved to 66.3%), Yes resolved. Net: creator +17.19, fader -20.00,
  trader +2.76.
- **Refund path**: a vault that cannot launch refunds both sides 1:1 (`refundBet`).
- **Launch timing rule**: `launch_bet_vault` requires `market_end_ts > now + 300` and odds within
  1% to 99%. The keeper launches promptly after the pre-market ends, and every market needs more
  than 5 minutes between the end of the pre-market and the deadline, plus headroom. If the keeper
  misses that window, the vault can only be refunded.
- **Toolchain**: devnet only accepts new deployments built for sBPF v3 (SIMD-0500). The program
  builds with Anchor 1.2.2 and Agave 4.4.2; run `source scripts/toolchain.sh` before `anchor build`.
- **take_registry** is deployed at `6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb`; config PDA
  `G3jYUjo29zcH6xiy1EVTMSVkx1UrPGkEAc9NLJuct9q`, with one key as both curator and resolver.
- **CoinGecko adapter** returns the window mean from both the public GeckoTerminal host and the
  Analyst `pro-api` host. The key is sent as a header, so evidence URLs never contain it.
- **Create-market flow**: submit, approve, keeper opens it on-chain; rejected and failed paths too.

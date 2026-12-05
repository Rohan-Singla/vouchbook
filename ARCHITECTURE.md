# Vouchbook: architecture

Status: v4, 2026-12-06 (branch `orderbook`: our own order book replaces pm-AMM; backend in
`docs/SYSTEM_DESIGN.md`, exchange design in `docs/ORDERBOOK.md`). Targets: Solana "Perps and
Prediction Markets" hackathon, main track, submissions close **Tue 2026-12-08, 4:00pm ET** (the
pm-AMM version of the app stays on branch `master`); CoinGecko Long Tail, by 15 December 23:59
UTC. Devnet only.

The product was first called "Back the Take", and code identifiers still say `take` (the
`take_registry` program, `/take/[id]` routes, `take:new`). In the product and the docs a take is a
**market**.

## 1. Product in one paragraph

A creator posts a price call on X ("SOL closes above $70 on Friday"). Vouchbook turns it into a
Yes/No **market**: an explicit contract with a token, a CoinGecko pool, a price line, a deadline
and a resolution rule, linked to the original post. Followers **back** the creator (same side) or
**fade** them (other side). The **pre-market** is an opening auction: buy orders on both sides
rest, and when it ends they all fill at one opening price. Then the market trades on a live order
book until trading ends. At the deadline a resolver reads the price, the market **resolves**,
winners redeem, and the market keeps a permanent receipt: who called it, who backed it, who faded
it, and what happened.

## 2. Key decision: our own order book, settled on chain

The first version traded on pm-AMM's bet vault (an external AMM program). This branch replaces it
with a Polymarket-style hybrid exchange (the model of Polymarket's CTF Exchange): an off-chain
matcher pairs signed orders, and our `vouch_exchange` program settles every match on chain.

Why we moved off pm-AMM:

- **Throughput.** Every pm-AMM swap on a market wrote one account at about 530k compute units,
  roughly 55 trades a second per market. A settlement on our exchange measured 60k to 72k compute
  units on devnet, and matching itself happens off chain.
- **No gas per order.** Users deposit once; orders and cancels are signed messages, not
  transactions.
- **A creator fee we can pay.** pm-AMM sent the market's share of the swap fee into the bet vault.
  Our program collects the fee per market and pays the creator for a right call on chain.
- **Pre-market shares are tradable.** Auction fills are ordinary Yes/No shares, sellable as soon as
  the market is live.

What it costs: users trust our operator to match fairly (it can delay or skip orders, but cannot
trade for anyone or at a worse price than they signed, see 4.2), and a new market has no AMM to
quote it, so a house market maker quotes both sides on devnet.

What a user holds:

- **Exchange balance**: mUSDC deposited into the exchange vault, recorded in a `Trader` PDA.
  Withdraw any time.
- **Shares**: Yes and No balances in a `Position` PDA per market, not SPL tokens. 1 Yes + 1 No is
  always backed by 1 mUSDC in the vault. A winning share redeems for 1 mUSDC; in a void market
  every share redeems for 0.5.

## 3. System overview

```
  X post ──> /create (web) ──> review queue ──> /admin (human)  ──> keeper opens it on-chain
             X sign-in (Privy)  (Postgres)        approve/reject      create_market + register_take

 +---------------------- Solana devnet -------------------------------+
 |  vouch_exchange (Anchor, Rust)                 <- ours             |
 |    vault, Trader balances, Market, Position, OrderFill            |
 |  take_registry (Anchor, Rust)                  <- ours             |
 |    Take PDA: creator, post URL, quote, terms, terms_hash, market,  |
 |              resolution { observed price, evidence URL + hash }    |
 +--^-------------^---------------^--------------------^-------------+
    |             |               |                    |
 deposit /    settle_match    indexer reads        keeper: resolution,
 withdraw /   open_live       exchange txs         resolve_market
 redeem       (matcher)          |
 (browser)        ^              v
    |             |     Redpanda ──> projector ──> Postgres, Valkey
    |             |              └──> ClickHouse (trade history)
 +--+-------------+-----------+   +-------------------------------------+
 |  web (Next.js)             |   |  api (Bun + Hono)                   |
 |  pages, order slip, book,  |<--|  REST + WebSocket, /rpc proxy,      |
 |  wallet signs orders       |   |  /api/exchange/* -> matcher (:4100) |
 +----------------------------+   +-------------------------------------+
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
  linked market account (field `bet_vault`: a `vouch_exchange` market, or a pm-AMM bet vault on
  `master`), the creator's side, and the resolution.
- Instructions: `init_config` / `set_roles`, `register_take` (curator; the linked account must be
  owned by `vouch_exchange` or pm-AMM), `confirm_take` (creator wallet), `record_resolution`
  (resolver; the program derives the outcome from the price), `close_without_outcome` (refunded,
  void or cancelled, each only in its valid window).

Terms are immutable after `register_take`. Editing or deleting the X post changes nothing.

### 4.2 `programs/vouch_exchange` (Anchor, Rust)

`5PHVkeXQ2LofzNsxaKBTFAiRb1jGYaTFq8eSGoQTtinD`. Holds all mUSDC in one vault owned by its config
PDA. Accounts: `Config` (admin, operator, vault, taker fee, accrued platform fees), `Trader`
(`["trader", owner]`, free mUSDC), `Market` (`["market", take_id]`: phase, pairs, volume,
`fee_pot`, auction shares per side, creator and winners' cuts), `Position`
(`["position", market, owner]`: Yes, No, and the part of each bought in the auction), `OrderFill`
(`["fill", owner, nonce]`: how much of one order has filled, or that it was cancelled).

- `deposit` / `withdraw`: the owner moves mUSDC in or out of their exchange balance.
- `create_market` (operator): before `register_take`, with the auction end and the trading end.
- `settle_match` (operator): settles one match between two signed orders. The order text (format
  in `packages/shared/src/exchange.ts`, `orderMessage`) names the market, side, outcome, size,
  limit price, nonce and expiry. On an order's first fill the transaction must carry an Ed25519
  instruction verifying the owner's signature over that text; the fill account then stores its
  hash. The program checks both limits, expiry, remaining size and balances before moving anything.
  Three kinds: **normal** (a buy and a sell of one outcome: shares one way, mUSDC the other),
  **mint** (a Yes buy and a No buy: together they pay 1 mUSDC per new pair), **merge** (a Yes sell
  and a No sell: the pair is destroyed and its 1 mUSDC split). The auction settles only mints.
- `open_live` (operator): after the auction end, the market trades live.
- `cancel_order` (owner): marks an order cancelled on chain, whatever the matcher does.
- `resolve_market` (anyone): reads the registry `Take`. Resolved: records Yes or No. Refunded,
  void or cancelled: the market is void. Splits the fee pot (4.7).
- `redeem` (owner): 1 mUSDC per winning share (0.5 per share if void), plus its share of the
  winners' cut, into the exchange balance.
- `claim_creator_fee` (linked creator wallet), `collect_platform_fees` (admin).

Trust: the operator (the curator key `8HnwA9vyAVT9aBHLamzhV62xq8FgrAQkUbrcZmBicGCK` on devnet) can
only settle orders users signed, at their limit or better, and never more than their size. It can
refuse, delay or reorder orders; it cannot move funds otherwise. A user can always cancel on chain
and withdraw. `settle_match` writes only the two traders, their positions, their fill records and
the market; it reads the config without writing it, so different markets can settle in parallel,
while settlements on one market serialise on its market account.

### 4.3 `services/matcher` (Bun, TypeScript)

The off-chain half of the exchange. Internal HTTP on `127.0.0.1:4100`; the API forwards
`/api/exchange/*` to it.

- One in-memory book per market, rebuilt from Postgres (`orders`, `fills`, `book_markets`) on
  start. A single Yes-priced book: buy Yes and sell No are bids, sell Yes and buy No are asks, so
  Yes and No traders share one pool of liquidity. Price-time priority, at the resting order's price.
- Accepts an order only if the signature verifies and the owner's exchange balance (or shares, for
  a sell) covers it after everything already reserved by their open orders and unsettled matches.
- **Opening auction**: during the pre-market it takes buys only, and shows the indicative clearing
  price. At the pre-market end it picks the one Yes price that matches the most volume. If nothing
  crosses or the matched volume is below the creator's minimum, it cancels every order and marks
  the market refunded: nothing was taken, since auction orders settle only at the clearing. Just
  before clearing it re-reads every bidder's balance and drops orders a withdrawal left unfunded.
  Otherwise every match settles at that price and it calls `open_live`.
- **Settlement queues**: one per market, so markets settle in parallel. Every match goes on chain
  with `settle_match`, one transaction each, in the order made. Network errors are retried; a match the program refuses (funds withdrawn, order
  cancelled on chain) fails and its orders leave the book.
- At the trading end it closes the market and cancels open orders.
- `mm.ts`: the house market maker (devnet). Keeps a buy-Yes and a buy-No quote on every live
  market, 2 cents either side of the last price.

### 4.4 `services/keeper` (Bun, TypeScript)

One long-running process holding the **curator** (also the exchange operator) and **resolver**
keys. Every ~15s:

1. Cancels markets an admin pulled during their pre-market, then claims approved requests from the
   review queue in Postgres and opens them through `openTake` (`create_market` and `register_take`
   in one transaction), the same code path as the `take:new` CLI, writing the result back. When the
   post's author listed the market, their wallet is recorded as the creator wallet.
2. Pre-market over and the matcher refunded it: registry `Refunded`, then `resolve_market`.
3. Deadline plus 90 seconds passed: read CoinGecko, `record_resolution`, then `resolve_market`.
4. No usable price for 6 hours (20 for Fear & Greed): registry `Void`, then `resolve_market`.
5. Any take already refunded, void or cancelled in the registry: `resolve_market`.

Every step is re-derived from chain state, so a crash or restart mid-step is safe. Each market is
leased to one keeper at a time (`keeper_jobs`), so more than one keeper can run.

### 4.5 Price source: CoinGecko on-chain OHLCV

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

### 4.6 `apps/web` (Next.js 16 App Router, TypeScript)

- `/`: landing page with live stats and a featured market.
- `/markets`: market cards (creator, question, chance, price sparkline, Back and Fade prices),
  filtered by Pre-market, Live, Resolved and the browser's Watchlist; odds shown as cents, chance
  or decimal odds. Markets an admin hid are left out.
- `/take/[id]`: the question, a chance-over-time chart and the price chart against the price line,
  an odds breakdown, the creator's quote, timeline, rules, tabs for activity / your position /
  your history / pre-market fills, contract details with the terms hash re-checked in the browser,
  the order slip, the creator panel and related markets. The slip places limit orders (Back or
  Fade, buy or sell, price and shares), shows the book, and during the pre-market the auction's
  progress toward the minimum and its indicative price. Deposit and withdraw sit under it. Becomes
  a receipt once resolved; OG image for X unfurls. Activity comes from the indexer, which decodes
  the exchange's events for each market.
- `/create`: a creator lists their own call. Requires an X login through Privy, and the API refuses
  a post the signed-in account did not write, so jokes and offhand posts never become markets
  without the creator.
- `/admin`: the admin dashboard (X login on the `ADMIN_X_IDS` or `ADMIN_X_HANDLES` allowlist, or the review token;
  not indexed): needs-attention alerts, keeper heartbeat, curator balance, the review queue with live
  price and liquidity checks and edit-before-approve, every market, and an audit trail of decisions.
  `/review` redirects here.
- `/creator/[handle]`: the creator's scorecard (calls, hit rate, market confidence, what backers
  and faders won) and reach on X.
- `/portfolio` and `/leaderboard`: P&L from the indexed trade history (ClickHouse). Void markets
  are left out of scores.
- Claims: the header shows what the connected wallet can redeem (and a right creator's fee), and a
  "You won" popup appears when a market it holds resolves (WebSocket update). Payouts land in the
  exchange balance. The built-in wallet also claims on its own once a minute (it signs without a
  prompt).
- Moderation (Postgres): hidden markets, and cancel requests the keeper carries out with
  `close_without_outcome(Cancelled)` during the pre-market.

Wallets: **Connect wallet** offers Phantom, Solflare and Backpack through Wallet Standard, or
**Create a wallet with X**, a Privy embedded Solana wallet whose key Privy holds (never the browser).
The wallet must be able to sign messages, since every order is a signed message.
No secret ever reaches the browser: `/api` and `/rpc` go to `services/api`.

X data without a paid API: posts from `cdn.syndication.twimg.com/tweet-result`, profiles (followers,
posts, recent likes) from `syndication.twitter.com/srv/timeline-profile`. Both are undocumented and
best effort; the UI shows "n/a" when they return nothing.

### 4.7 Fees

Auction fills and resting orders pay nothing. A live trade's taker pays 2% (200 bps) of its
notional into the market's `fee_pot`. At `resolve_market` half goes to the platform and half is the
pot. If the creator was right and the take has a linked creator wallet, the creator gets half the
pot (0.5% of live notional) through `claim_creator_fee`; the rest goes to pre-market winners pro
rata to the winning shares they bought in the auction, paid with `redeem`. If the creator was
wrong, auction winners get the whole pot. With no winning auction shares, their part goes to the
platform. A void market shares the pot over all auction shares.

## 5. Market lifecycle

```
Registered ──> Pre-market ──(auction clears)──+──> Live ──(trading ends)──> Resolving ──> Resolved
               (auction)                      |                                  |
                                              +──> Refunded (below minimum)      +──> Voided (no valid price)
               admin cancel ──> Cancelled
```

Refunded, cancelled and voided markets resolve as void on the exchange: any shares redeem for 0.5
each (after a refund or a cancel there are none, because no auction match settled).

## 6. Repo layout

```
backtake/
  programs/take_registry/     Anchor program (Rust): terms, resolution
  programs/vouch_exchange/    Anchor program (Rust): balances, settlement, payouts
  apps/web/                   Next.js app (TS), no server secrets
  apps/docs/                  product docs (Fumadocs)
  services/api/               HTTP + WebSocket API (Bun, Hono)
  services/matcher/           order books, opening auction, settlement queue, house market maker
  services/indexer/           exchange transactions -> events on Redpanda
  services/projector/         events -> Postgres, Valkey live updates
  services/keeper/            keeper loop, openTake, take:new CLI, CoinGecko adapter (TS)
  packages/shared/            program IDs, order format, price encoding, canonical terms hash, IDLs (TS)
  packages/chain/             chain readers and signing helpers shared by the services
  packages/db/                Postgres, ClickHouse, Valkey, Kafka clients and migrations
  infra/                      docker-compose for the local data stack
  spikes/bet-vault/           first end-to-end devnet run of a pm-AMM bet vault (historical)
```

## 7. Out of scope for the hackathon

Arbitrary natural-language markets, mainnet, on-chain oracle verification of the resolution, and
an operator that does not have to be trusted for liveness (the auction's single clearing price and
price-time priority are the matcher's rules, not the program's).

## 8. Open questions

- Whether submitting the same project to both hackathons is allowed (not yet checked against
  either official rules page).
- Where everything runs during judging: free tiers of managed hosts (web, API and workers, Postgres,
  Valkey, ClickHouse, Redpanda), not yet set up.

## 9. Verified on devnet

- **A full order-book market** (take #31): opening auction cleared at 0.565 with 12 pairs, a live
  trade and a merge, close at trading end, CoinGecko resolution, redeem, and the creator fee claim.
  `settle_match` used 60k to 72k compute units per match.
- **Scripted tests**: `services/keeper/src/e2e-exchange.ts` runs every match kind, resolution and
  redeem directly against the program; `services/matcher/src/e2e-orderbook.ts <takeId>` runs a
  market through the whole stack (auction, live fills, merge, refusals, off-chain cancel). Matcher
  unit tests: `bun test` in `services/matcher` (`book.test.ts`).
- **Toolchain**: devnet only accepts new deployments built for sBPF v3 (SIMD-0500). The programs
  build with Anchor 1.2.2 and Agave 4.4.2; run `source scripts/toolchain.sh` before `anchor build`.
- **take_registry** is deployed at `6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb`; config PDA
  `G3jYUjo29zcH6xiy1EVTMSVkx1UrPGkEAc9NLJuct9q`, with one key as curator, resolver and exchange
  operator.
- **CoinGecko adapter** returns the window mean from both the public GeckoTerminal host and the
  Analyst `pro-api` host. The key is sent as a header, so evidence URLs never contain it.
- **Create-market flow**: submit, approve, keeper opens it on-chain; rejected and failed paths too.

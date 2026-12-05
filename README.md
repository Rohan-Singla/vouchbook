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
| **Pre-market** | The first phase. Early orders on both sides set the opening odds. If one side gets no orders, everyone is refunded |
| **Live** | The pm-AMM market is open; buy or sell Yes and No shares at the current price |
| **Resolving** | Trading has stopped and the resolution price is being measured |
| **Resolved** | The outcome is recorded on-chain; winners claim |
| **Chance** | The current probability that the creator is right. A share costs that many cents (29% = 29¢) and pays 1 mUSDC if it wins |
| **Volume** | mUSDC put into the market's pre-market |
| **mUSDC** | pm-AMM's devnet test dollar. It has no value |

## Try it

Open the app, and a devnet wallet is created in your browser and funded automatically (1,000 mUSDC
from the pm-AMM faucet, plus a little SOL for fees from our sponsor). There is nothing to install.
Or connect Phantom, Solflare or Backpack (set to devnet) from the wallet menu and use "Get test
funds".

1. Click **Start trading**, or pick a market on `/markets`. **Pre-market** markets take early
   orders; **Live** markets trade.
2. Choose **Back** or **Fade**, enter an amount, and confirm.
3. Watch the odds move. After the deadline the market resolves on its own.
4. If your side won, collect it. The built-in wallet collects winnings and refunds on its own
   within a minute while the site is open; with Phantom or another browser wallet, press **Claim
   all** on the portfolio (pm-AMM only pays the owner's signature, so nobody can claim for you).
   The market page turns into a receipt you can share on X.

### Create a market

`/create` turns an X post into a market. You connect your X account first (through Privy), so the
reviewer knows who asked for it. Then:

1. Paste the post link. The post and its author are read through X's public embed data.
2. Pick the market type (see below).
3. Pick the token with CoinGecko's on-chain search. Only coins CoinGecko lists can be used (this
   keeps out copycat tokens with the same ticker), and pools under $50k of liquidity are refused
   ($500k for hit markets).
4. Set the line, which side the creator takes, the deadline, how long the pre-market lasts and how
   long the resolution average is.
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

If the connected X account wrote the post, the request is marked as the creator's own, and the
market shows **confirmed by the creator**. Anyone else's request is a community submission, which
the creator can confirm later by connecting X and submitting the same post.

### Admin dashboard

`/admin` is for the people who review requests. Admins log in with an X account listed in
`ADMIN_X_HANDLES`, or with the review token. An Admin link appears in the header only for them.

- **Overview**: requests waiting and how long the oldest has waited, markets open, pre-market
  volume, the curator wallet's SOL, approval rate, and a **Needs attention** list: the keeper has
  not checked in for 90 seconds, the curator wallet is under 0.5 SOL, a market's pre-market ended
  but it has not opened, a deadline passed 10 minutes ago without a result, a request failed to
  open, or a request whose pre-market no longer fits before its deadline.
- **Queue**: each request with the X post, who asked (the creator, verified with X, or a community
  member), and live checks: pool liquidity, the current price against the line, and when the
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

The keeper's heartbeat is its poll of the queue, so "Keeper online" means it fetched the queue in
the last 90 seconds.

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
- Tabs at the bottom: **Activity** (every order, trade, claim and refund, decoded from the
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

- `/creator/<handle>`: the creator's record on Vouchbook (hit rate, the odds the market gave them,
  what backing them returned), their reach on X (followers, posts, recent likes, from X's public
  embed data, which is unofficial and best effort), and every market listed for them.
- `/portfolio`: your positions, cost, value and P&L, read from your wallet's mUSDC transactions
  on-chain, so it is the same in any browser.
- `/leaderboard`: creators by calls they got right, traders by realised P&L on resolved markets.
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
   market resolves. If one side has no orders, everyone is refunded.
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
| Pre-market orders, odds, live AMM, payouts, refunds, void | pm-AMM `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (bet vaults) | no, integrated |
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
  the 5 one-minute closes ending at the deadline, so a single trade at the deadline cannot flip the
  outcome. A minute with no trades carries the previous close.
- **Listing guard:** token search keeps only coins CoinGecko lists (`coingecko_coin_id`), and a
  market is refused if its pool has under $50k of liquidity.
- **Price charts:** the market page charts the pool price (2H, 12H, 3D, 30D, with a hover readout) against the price line, and every market card shows the current price, 24h change and a sparkline. Pool name, DEX, liquidity and volume come from the same API.
- **Evidence:** the public GeckoTerminal URL for the exact candles used, plus a hash of the raw
  response, recorded on-chain.

We do not resolve on the aggregated `/coins/{id}/market_chart/range` endpoint: 1-minute data there
is Enterprise-only and CoinGecko documents that values may be revised for up to 2 days. The API key
stays server-side (keeper and Next.js route handlers) and never reaches the browser.

## Trust model, stated plainly

The resolver is a disclosed signing key run by the keeper. It cannot record a price and an outcome
that disagree, because the program computes the outcome, and it publishes the evidence URL and
hash. It is still trusted to report the price honestly. If it never resolves, the bet vault's void
path refunds every pre-market order pro-rata after a grace period. Outside traders holding only one side get nothing
from a void; the UI says so.

## Repo

```
programs/take_registry/   Anchor program (Rust)
services/keeper/          keeper loop, take:new CLI, CoinGecko price adapter (TypeScript)
packages/shared/          program IDs, exact price encoding, canonical terms hash, IDL
apps/web/                 Next.js 16 app (TypeScript): markets, market page, trade panel, create and review, portfolio, leaderboard, share images
spikes/bet-vault/         the first end-to-end devnet run of a bet vault (exploration code)
ARCHITECTURE.md           design, and the decisions behind it
brand.md                  design brief: palette, type, do and don't
```

## Run it locally

Requirements: Node 22+, pnpm 10, and for the program only, Anchor 1.2.2 and Agave 4.4.2.

```bash
pnpm install
```

### Environment

`services/keeper/.env`

| Variable | Needed | What |
|---|---|---|
| `COINGECKO_API_KEY` | recommended | Analyst key. Without it the public GeckoTerminal host is used, with lower rate limits. |
| `RPC_URL` | optional | devnet RPC; defaults to `https://api.devnet.solana.com` |
| `CURATOR_KEY` / `RESOLVER_KEY` | optional | keypair names under `keys/`; both default to `curator` |
| `VOUCHBOOK_URL` / `REVIEW_TOKEN` | for `/create` | where the web app runs, and the review token; the keeper opens approved markets from its queue |

`apps/web/.env.local`

| Variable | Needed | What |
|---|---|---|
| `COINGECKO_API_KEY` | recommended | used only by `/api/candles` and `/api/pool`, server-side |
| `NEXT_PUBLIC_RPC_URL` | optional | devnet RPC for the browser; a free tier without `getProgramAccounts` works |
| `SPONSOR_SECRET` | yes, for new visitors | JSON byte array of a devnet keypair that tops up burner wallets with fee SOL |
| `REVIEW_TOKEN` | for `/create` | long random token for `/admin` and the keeper (same value as the keeper's) |
| `ADMIN_X_HANDLES` | optional | X accounts that may use `/admin` through X login, comma separated, no `@` |
| `NEXT_PUBLIC_PRIVY_APP_ID` / `PRIVY_APP_SECRET` | for X login | Privy app with Twitter login and identity tokens on; without them `/create` runs with no login |
| `SUBMISSIONS_FILE` | optional | where the review queue is stored (default `apps/web/data/submissions.json`; use a persistent disk in deployment) |

Keypairs live in `keys/` (gitignored): `curator.json` must hold devnet SOL, since it creates bet
vaults (~0.05 SOL each) and registers takes.

### Keeper

```bash
pnpm --filter @backtake/keeper start
```

Every 15 seconds it opens approved markets from the review queue and walks every open market:

| State | Action |
|---|---|
| pre-market ended, both sides have orders | `launchBetVault` (must happen while more than 5 minutes of trading remain) |
| pre-market ended, cannot launch | mark the market refunded; everyone reclaims their orders |
| deadline + 90 s passed | read CoinGecko, `resolveBetVault`, `record_resolution`, `settleBetVault` |
| no usable price for 6 hours | mark the market voided; the bet vault refunds everyone after its grace period |

Every step is re-derived from chain state, so a crash or restart mid-step is safe. Logs go to
`services/keeper/keeper.log`.

### Open a market from the command line

```bash
pnpm --filter @backtake/keeper take:new \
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

### Web

```bash
pnpm --filter @backtake/web dev
```

### Program

Devnet only accepts new deployments built for sBPF v3 (SIMD-0500), which needs Anchor 1.2.2 and
Agave 4.4.2. `scripts/toolchain.sh` puts both first on `PATH` for the current shell without touching
your global install.

```bash
source scripts/toolchain.sh
anchor build
cargo test -p take_registry --lib
pnpm idl:sync          # copy the IDL and types into packages/shared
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

## Known limits

- The keeper and web app are not deployed yet; markets only progress while the keeper runs.
- "Confirmed by the creator" comes from the X login, not yet from the on-chain `confirm_take`.
- Creators do not earn a fee yet: pm-AMM's creator share of the trading fee goes to the bet vault.
- X data comes from undocumented public embed endpoints and can stop working without notice.
- The only contract is "strictly above at the deadline". "Touches at any point" is a different
  contract and is not supported.

Data by CoinGecko API.

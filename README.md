# Vouchbook

**Talk is cheap. Now it has odds.** Price calls on X become markets you can back or fade, and a scoreboard of who was right.

Vouchbook turns a creator's call ("SOL closes above $70 on Friday") into a Yes/No prediction market
with a price line, a deadline and a named CoinGecko price source. Followers **back** the creator
(agree) or **fade** them (disagree). The market trades on [pm-AMM](https://github.com/sparkfun-labs/pm-amm)
until the deadline, CoinGecko data decides the outcome, and the market becomes a permanent public
receipt of who called it, who took each side, and what happened.

Built on **Solana devnet** for the Solana Perps and Prediction Markets hackathon (main track and the
pm-AMM bounty) and the CoinGecko Long Tail hackathon. Everything uses play money (mUSDC).

Live: https://vouchbook.space · Docs: https://docs.vouchbook.space/docs

| | |
| -- | -- |
| ![Landing page with the market closing soonest](docs/screenshots/landing.png) | ![Markets grid](docs/screenshots/markets.png) |
| ![A resolved market: receipt, CoinGecko evidence and resolution rule](docs/screenshots/market-resolved.png) | ![A creator's scorecard](docs/screenshots/creator.png) |

**Built during the hackathons.** The whole project was built from 1 December: the first commit in
this repository is dated 4 December 2026, and everything in it, CoinGecko settlement included, came
after that.

## How a market works

```
listed ──────────> pre-market ─────────> live ───────────────> resolving ──────────> resolved
anyone lists a     backers and faders    a pm-AMM market;      trading stops; the    outcome on chain,
call from X;       put in orders; they   anyone buys or sells  mean of 1-minute      winners claim,
terms go on chain  set the opening odds  Yes and No shares     closes is the price   page is a receipt
```

1. **Anyone lists a call.** They sign in with X and paste a public post, their own or someone
   else's. They pick the type, token, line, deadline, pre-market length and the **minimum to go
   live** (10 to 500 mUSDC). A reviewer approves it, turning down jokes and offhand posts. A
   listing by the post's author shows as confirmed by the creator; any other shows who listed it.
2. **The terms are locked on chain.** Before anyone trades, the token, pool, line, deadline,
   resolution rule, source post and the creator's exact words are written to our `take_registry`
   program with a sha256 of the canonical terms. The market page re-checks that hash in your browser.
3. **Pre-market.** A pm-AMM bet vault collects orders on both sides; the split sets the opening
   odds. If the total misses the market's minimum, one side is empty, or the odds fall outside
   1% to 99%, everyone is refunded in full.
4. **Live.** The vault seeds a pm-AMM market. Yes and No shares are SPL tokens in your wallet,
   priced in cents of probability, and pay 1 mUSDC if they win.
5. **Resolved.** After the deadline the keeper reads CoinGecko, records the price, the public
   evidence URL and a hash of the raw response on chain, and the program itself derives Yes or No.
   The creator's scorecard updates: calls, hit rate, and what their backers and faders won or lost.

**Market types:** Above / Below a price, Up or Down from now, Price range, Hit price / Drop to,
Coin A outperforms coin B, the CoinGecko Fear & Greed index, and **Long / Short**: a trade posted with
a take profit and a stop, which resolves Yes if the take profit trades first.

## How CoinGecko API is used

CoinGecko is the oracle: no market resolves without it. Every call goes through our own servers,
and the key never reaches the browser.

| What | Endpoint | Where |
| -- | -- | -- |
| **Resolving markets.** At the deadline the keeper reads 1-minute candles for the market's pool. Above/below markets use the mean close over a short window; "hits" and "drops to" markets check every candle's high or low across the live period | `/onchain/networks/solana/pools/{pool}/ohlcv/minute` | `services/keeper/src/price-source.ts` |
| **Evidence on chain.** The keeper writes the price, the public CoinGecko URL it read, and a sha256 of the raw response to `take_registry`, so anyone can re-fetch it and check | same response | `services/keeper`, `programs/take_registry` |
| **Listing a call.** Pool search to pick the market's pool, pool details to check its base token and liquidity (a "hits" market needs a deeper pool), and coin search to warn about copycat tickers | `/onchain/search/pools`, `/onchain/networks/solana/pools/{pool}`, `/search` | `services/api/src/routes/tokens.ts`, `submissions.ts` |
| **Charts.** The pool price on every market page, with the line and resolution window | `/onchain/networks/solana/pools/{pool}/ohlcv/{timeframe}` | `services/api/src/routes/candles.ts` |
| **Scoring calls without a market.** Logged calls are checked against hourly prices | `/coins/{id}/market_chart/range`, `/coins/{id}/ohlc/range` | `services/api/src/lib/coingecko.ts` |
| **Other market types.** "Coin A outperforms coin B" resolves on aggregated prices; Fear & Greed markets resolve on the index | `/coins/{id}/market_chart/range`, `/global/fear_and_greed_chart` | `services/keeper/src/price-source.ts` |
| **Context.** BTC, ETH and SOL prices in the markets grid, and news on each market | `/coins/markets`, `/news` | `services/api/src/routes/majors.ts`, `news.ts` |

Why on-chain DEX data matters here: creators mostly call long-tail tokens that only trade on a DEX.
CoinGecko's pool candles let us list and settle a market on almost any Solana token with a liquid
pool, not just the majors.

## How Solana is used

- **Two programs on devnet.** pm-AMM (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`) holds the
  money: pre-market orders in a bet vault, then a live market where Yes and No are SPL tokens.
  Our Anchor program `take_registry` (`6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb`) holds each
  market's terms, the creator's exact words and the CoinGecko evidence, and decides Yes or No
  itself from the recorded price.
- **Wallets.** Phantom, Solflare and Backpack, or a Privy embedded wallet created from an X login.
  Every order, trade and claim is a transaction the user signs.
- **Blinks.** Every market is a Solana Action, so a market link shared on X can be bet on from the
  post.
- **Indexing.** An indexer decodes every pm-AMM transaction into events that drive positions,
  scorecards and the live feed.

## How we built it

| Layer | What |
| -- | -- |
| **On chain** | [pm-AMM](https://github.com/sparkfun-labs/pm-amm) bet vaults and markets for orders, odds, trading, payouts and refunds (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`). Our Anchor program `take_registry` (`6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb`) for terms, source post, creator quote and resolution evidence; prices are stored as `mantissa x 10^expo` so a $0.000002 BONK line compares exactly |
| **Price data** | CoinGecko on-chain DEX OHLCV for resolution (any token with a pool, which covers the long-tail tokens creators actually call), coin search as a listing guard against copycat tickers, pool charts, news, the Fear & Greed index. The API key never leaves the server |
| **Web** | Next.js 16 and Tailwind, browser wallets (Phantom, Solflare, Backpack), and Privy for X sign-in plus an embedded wallet for people without one |
| **Backend** | Bun services: a Hono HTTP and WebSocket API; an **indexer** that decodes every pm-AMM transaction into events on Redpanda; a **projector** that applies them to Postgres and ClickHouse and pushes live updates through Valkey; and a **keeper** that opens, launches, resolves and settles markets on a 15-second loop |
| **Docs** | Fumadocs product docs in `apps/docs` |

```
X post ──> /create ──> review ──> keeper ──> take_registry + pm-AMM (devnet)
                                                     │
                                  indexer <──────────┘  every pm-AMM transaction
                                     │ Redpanda
                                  projector ──> Postgres, ClickHouse ──> API ──> web (HTTP + WebSocket)
                                                                          ^
                                                            CoinGecko ────┘  (the keeper reads it too, to resolve)
```

More detail: [`ARCHITECTURE.md`](ARCHITECTURE.md) (programs, lifecycle, decisions) and
[`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md) (what lives where in the backend).

## Run it

Needs Bun 1.3+ and Docker.

```bash
bun install
bun run infra:up       # Postgres, ClickHouse, Valkey, Redpanda
bun run migrate
bun run dev            # api, indexer, projector and web
bun run dev:keeper     # only when no other keeper (the VM's) is running: it acts on chain
bun run docs           # product docs on :3001 (optional)
```

The app is on http://localhost:3000. Copy each `.env.example` to `.env` first; every secret stays in
`services/*` and the browser never sees one. [`docs/TESTING.md`](docs/TESTING.md) walks through a
full market with what to expect at each step, and [`docs/DEPLOY.md`](docs/DEPLOY.md) deploys it all
for $0.

## Verified on devnet

- A full market with no manual steps: listing, pre-market, launch, live trading, CoinGecko
  resolution, evidence on chain, payouts.
- The refund path, long-tail markets on WIF and BONK, and the create, review and open flow end to end.
- Buying both sides and redeeming the pair, with activity and positions matching the chain.
- 27 devnet markets indexed with positions matching the chain, and a replayed event stream changing
  nothing.

## Limitations today

- **Beta, devnet and play money only.** Nothing here has been audited, and it changes often.
- **About 55 trades a second per market.** Every trade is a pm-AMM swap of about 530k compute
  units that writes the market's one pool account, so one market fits about 22 trades per Solana
  block. Each trade is its own wallet transaction with a network fee. Markets run in parallel.
- **Thin markets.** A market is only as deep as its pre-market, and nothing checks how many
  different wallets filled it, so one wallet can meet the minimum alone.
- **Fees are shown, not paid yet.** Each market and creator page shows what the creator earned; on
  devnet the 1% still goes to the vault for pre-market winners, and the platform earns nothing.
- **A fixed set of market types.** Free-form calls are not supported.
- **Limited X data.** Posts and profiles come from X's free public embed pages, not the paid X API:
  undocumented, rate limited, sometimes empty (follower counts show n/a), and they can stop
  working without notice.

## Where it goes next

- **Mainnet** with real USDC, after an audit of `take_registry`.
- **Fee split:** every live trade pays pm-AMM's 2% fee, and 1% of it is ours to direct. Of live
  volume: 0.4% to the post's author only when the call is right, claimed by signing in with X
  whoever listed it (unclaimed after 90 days goes to pre-market winners); 0.2% to the lister; 0.2%
  to the platform; 0.2% to pre-market winners, plus the author's share when the call is wrong.
  Needs a registry change and an escrow the author claims with X.
- **Creator identity on chain:** link the creator's wallet to their X account through `confirm_take`.
- **Busier markets:** an off-chain order book with on-chain settlement. A working version is on
  the `orderbook` branch; `docs/AMM_VS_ORDERBOOK.md` there compares the two.
- **Paid X API access:** we already read X through its free public embeds, which are rate limited;
  the paid X API means reliable posts, profiles and follower counts, and spotting new calls as
  they are posted.
- **A Vouchbook API:** a public API so other apps, bots and dashboards can build on Vouchbook:
  markets, live odds, receipts and creator track records.
- **Any call:** parse a free-form post into terms instead of a fixed set of types.
- **Notifications** when a market goes live, refunds or resolves, and **automated review** for
  low-risk requests.

Data by CoinGecko API.

# Vouchbook

**Creators make price calls on X. Here they have to stand behind them.**

Vouchbook turns a creator's call ("SOL closes above $70 on Friday") into a Yes/No prediction market
with a price line, a deadline and a named CoinGecko price source. Followers **back** the creator
(agree) or **fade** them (disagree). The market trades on an order book, matched off chain and
settled on chain the way Polymarket does it, until the deadline, CoinGecko data decides the outcome, and the market becomes a permanent public
receipt of who called it, who took each side, and what happened.

Built on **Solana devnet** for the Solana Perps and Prediction Markets hackathon and the CoinGecko
Long Tail hackathon. Everything uses play money (mUSDC).

> This is the `orderbook` branch. `master` is the earlier version that trades on
> [pm-AMM](https://github.com/sparkfun-labs/pm-amm).

## How a market works

```
listed ──────────> pre-market ─────────> live ───────────────> resolving ──────────> resolved
creator lists      orders collect; an    an order book:        trading stops; the    outcome on chain,
their own post;    opening auction sets  anyone buys or sells  mean of 1-minute      winners redeem,
terms go on chain  one price for all     Yes and No shares     closes is the price   page is a receipt
```

1. **A creator lists their own call.** They sign in with X, and only a post's author can list it, so
   nobody can turn someone else's joke into a market. They pick the type, token, line, deadline,
   pre-market length and the **minimum to go live** (10 to 500 mUSDC). A reviewer approves it.
2. **The terms are locked on chain.** Before anyone trades, the token, pool, line, deadline,
   resolution rule, source post and the creator's exact words are written to our `take_registry`
   program with a sha256 of the canonical terms. The market page re-checks that hash in your browser.
3. **Pre-market.** Backers and faders place orders. When the pre-market ends, an opening auction
   fills every crossing order at one price, the one that matches the most. If that misses the
   creator's minimum, or nothing crosses, nothing is filled and nobody has paid anything.
4. **Live.** An order book opens: buy or sell Yes and No shares at any price from 1 to 99 cents.
   A share pays 1 mUSDC if it wins. Yes and No traders share one book, so a Yes buyer can be
   matched with a No buyer (they mint a pair) as well as with a Yes seller.
5. **Resolved.** After the deadline the keeper reads CoinGecko, records the price, the public
   evidence URL and a hash of the raw response on chain, and the program itself derives Yes or No.
   Winners redeem 1 mUSDC a share. The creator's scorecard updates: calls, hit rate, and what their
   backers and faders won or lost.

**How trading works.** You deposit mUSDC into the exchange once. After that an order is a message
your wallet signs, not a transaction: no fee to place or cancel, and with the embedded wallet no
pop-up either. Our matcher pairs orders by price, then time, and settles every match on chain,
where the program checks both signatures. It can only move funds the way an order you signed says,
at your price or better. Withdraw whenever you like.

**Fees.** Live trades cost the taker 2%; the opening auction is free. The fees collect in the
market. At resolution half go to Vouchbook and half to a pot: when the creator was right, they get
half of it (0.5% of live volume) and the pre-market winners share the rest; when they were wrong,
the pre-market winners get it all. Paid on chain, not just shown.

**Market types:** Above / Below a price, Up or Down from now, Price range, Hit price / Drop to,
Coin A outperforms coin B, and the CoinGecko Fear & Greed index.

## How we built it

| Layer | What |
| -- | -- |
| **On chain** | Our exchange program `vouch_exchange` (`5PHVkeXQ2LofzNsxaKBTFAiRb1jGYaTFq8eSGoQTtinD`) holds deposits and positions and settles signed orders: Ed25519 signature checks through instruction introspection, partial fills tracked per order, mint, merge and normal matches, fees, resolution from the registry and redemption. Our Anchor program `take_registry` (`6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb`) for terms, source post, creator quote and resolution evidence; prices are stored as `mantissa x 10^expo` so a $0.000002 BONK line compares exactly |
| **Price data** | CoinGecko on-chain DEX OHLCV for resolution (any token with a pool, which covers the long-tail tokens creators actually call), coin search as a listing guard against copycat tickers, pool charts, news, the Fear & Greed index. The API key never leaves the server |
| **Web** | Next.js 16 and Tailwind, browser wallets (Phantom, Solflare, Backpack), and Privy for X sign-in plus an embedded wallet for people without one |
| **Backend** | Bun services: a **matcher** that keeps each market's book in memory, runs the opening auction and settles matches on chain in order; a Hono HTTP and WebSocket API that fronts it and streams the book; an **indexer** that decodes every exchange transaction into events on Redpanda; a **projector** that applies them to Postgres and ClickHouse and pushes live updates through Valkey; a **keeper** that opens, resolves and settles markets on a 15-second loop; and a house **market maker** that quotes both sides on devnet |
| **Docs** | Fumadocs product docs in `apps/docs` |

```
signed orders ──> API ──> matcher ──settle_match──> vouch_exchange (devnet)
X post ──> /create ──> review ──> keeper ──> take_registry ──┘ │
                                  indexer <────────────────────┘  every exchange transaction
                                     │ Redpanda
                                  projector ──> Postgres, ClickHouse ──> API ──> web (HTTP + WebSocket)
                                                                          ^
                                                            CoinGecko ────┘  (the keeper reads it too, to resolve)
```

More detail: [`docs/ORDERBOOK.md`](docs/ORDERBOOK.md) (the exchange design),
[`ARCHITECTURE.md`](ARCHITECTURE.md) (programs, lifecycle, decisions) and
[`docs/SYSTEM_DESIGN.md`](docs/SYSTEM_DESIGN.md) (what lives where in the backend).

## Run it

Needs Bun 1.3+ and Docker.

```bash
bun install
bun run infra:up       # Postgres, ClickHouse, Valkey, Redpanda
bun run migrate
bun run dev            # api, matcher, indexer, projector, keeper and web
bun run docs           # product docs on :3001 (optional)
```

The app is on http://localhost:3000. Copy each `.env.example` to `.env` first; every secret stays in
`services/*` and the browser never sees one. [`docs/TESTING.md`](docs/TESTING.md) walks through a
full market with what to expect at each step, and [`docs/DEPLOY.md`](docs/DEPLOY.md) deploys it all
for $0.

## Verified on devnet

- A full market through the running stack: signed orders, the opening auction (12 pairs cleared at
  56.5 cents), live trades and a merge settled within seconds, trading closed on time, CoinGecko
  resolution, redemption, and the creator's fee claimed, with non-creators and second claims refused.
- An on-chain test of every path (`services/keeper/src/e2e-exchange.ts`): mint, normal and merge
  matches, partial fills that reuse a signature, overfills, tampered and unsigned orders, cancels,
  resolution, payouts, and a vault left holding exactly the platform fees plus open deposits.
- Matcher unit tests for price-time priority, self-trade skipping and the auction (`bun test` in
  `services/matcher`).
- Indexed positions matching the chain, and a full re-index changing nothing.

## Limitations today

- **Devnet and play money only.** Nothing here has been audited.
- **The resolver is trusted.** A disclosed keeper key reports the CoinGecko price. The program
  derives the outcome from that price and the evidence is public, but no oracle verifies the price
  on chain. If it never resolves, the vault refunds pre-market orders after a grace period.
- **Reviews are manual.** An admin approves every market, which keeps quality up but does not scale.
- **The operator is trusted for liveness.** It can only settle what you signed, at your price or
  better, but it could delay or ignore orders. You can always cancel an order on chain and withdraw.
- **Thin markets.** Liquidity is the pre-market plus a house market maker on devnet, and nothing
  checks how many different wallets filled the auction, so one wallet can meet the minimum alone.
- **Creators can trade against themselves unseen.** The wallet that lists a market takes the
  creator's fee, but other wallets a creator owns are not linked, so a creator could quietly fade
  their own call.
- **Six fixed market types.** Free-form calls are not supported.
- **X data comes from unofficial public embed endpoints** and can stop working without notice.
- **One settlement transaction per match.** Matching is instant and markets settle in parallel,
  but within one market settlements queue on its market account, and the operator pays each fee.

## Where it goes next

- **Mainnet** with real USDC, after an audit of `vouch_exchange` and `take_registry`.
- **Trust-minimised resolution:** verify the price on chain instead of trusting one key.
- **Creator identity on chain:** have creators confirm their call from their wallet through
  `confirm_take`, so the market shows it was theirs.
- **Sybil resistance:** a minimum number of distinct wallets before a market goes live, and proof of
  personhood for creators.
- **Instant markets** seeded by outside market makers, so a call can trade the moment it is posted.
- **Batched settlement:** several matches per transaction with address lookup tables.
- **Any call:** parse a free-form post into terms instead of six fixed types.
- **Notifications** when a market goes live, refunds or resolves, and **automated review** for
  low-risk requests.

Data by CoinGecko API.

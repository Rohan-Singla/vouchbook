# Vouchbook

**Creators make price calls on X. Here they have to stand behind them.**

Vouchbook turns a creator's call ("SOL closes above $70 on Friday", "WIF reclaims 14 cents
before the hour is out") into a market with a deadline and a named price source. The creator backs
their own take with a stake. Followers back it or fade it. When the challenge closes, the pot
becomes a live pm-AMM market anyone can trade until the deadline. A CoinGecko price settles it, and
the take keeps a permanent receipt: who called it, who took each side, and what happened.

Built on **Solana devnet** for the Solana Perps and Prediction Markets hackathon (main track and the
pm-AMM bounty) and the CoinGecko Long Tail hackathon. Everything uses play money.

## Try it

Open the app, and a devnet wallet is created in your browser and funded automatically (1,000 mUSDC
from the pm-AMM faucet, plus a little SOL for fees from our sponsor). There is nothing to install.
Or connect Phantom, Solflare or Backpack (set to devnet) from the wallet menu and use "Get test
funds". mUSDC is pm-AMM's devnet test dollar and has no value.

1. Pick a market on `/markets`. **Open for challenge** takes accept stakes; **Live** takes trade.
2. Choose **Back @creator** or **Fade**, enter an amount, and confirm. No wallet popups.
3. Watch the odds move. After the deadline the take settles on its own.
4. If your side won, claim from the take page. The page turns into a receipt you can share on X.

`/create` lets anyone propose a market from an X post: the post is read through X's public embed
data, the token is picked with CoinGecko's on-chain search (only coins CoinGecko lists, pools with at
least $50k of liquidity), and the terms are checked. A reviewer approves or rejects it at `/review`,
and the keeper opens approved ones on-chain, so the curator key never leaves the keeper.
Creating a market needs an X login (through Privy) on `/create`; when the logged-in account is the post's author,
the submission is marked as theirs for the reviewer and the market shows "confirmed by the creator".
`/creator/<handle>` shows a creator's record (hit rate, the odds the market gave them, what backing
them returned) and their reach on X (followers, posts and recent engagement from X's public embed data, which
is unofficial and best effort). `/portfolio` shows your positions, cost, value and P&L, read from your wallet's mUSDC transactions
on-chain, so it is the same in any browser. `/leaderboard` ranks creators by calls they got right
and traders by realised P&L on finished markets. `/creator/<handle>` lists every market we have
listed for that creator, settled or not.

## How a take works

```
challenge ──────────> live market ──────────> settlement window ──> deadline ──> settled
creator backs,        pot becomes pm-AMM      trading closed;        CoinGecko   winners
followers back/fade   liquidity; anyone       mean of 1-minute       price       claim
(stakes set odds)     trades until window     closes is the price    recorded
```

1. **Terms first.** Before anyone stakes, the take's terms (asset, CoinGecko pool, threshold,
   deadline, settlement rule), the source post and the creator's exact words are written to our
   `take_registry` program, together with a sha256 of the canonical terms. Editing or deleting the
   post changes nothing. The take page recomputes the hash in your browser and shows whether it
   matches.
2. **Challenge.** A pm-AMM **bet vault** collects stakes on both sides. Stakes set the opening
   odds. If nobody takes the other side, every stake is refunded.
3. **Live market.** When the challenge closes, the keeper launches the vault. Half the pot becomes
   AMM liquidity (capped so a winning challenger can never get back less than their stake), and
   anyone can buy the creator's side or the other side.
4. **Settlement.** Trading closes when the settlement window opens, so nobody can trade while
   already knowing part of the settlement price. After the deadline the resolver reads the pool's
   1-minute candles from the CoinGecko API, records the price, the evidence URL and a hash of the
   raw response on-chain, and the registry program works out YES or NO from the recorded price.
5. **Receipt.** The take page becomes a receipt: settlement price, a CALLED IT or MISSED stamp,
   evidence link, and a share card that unfurls on X.

## What is on-chain

| Piece | Program | Ours? |
|---|---|---|
| Stakes, odds, live AMM, payouts, refunds, void | pm-AMM `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` (bet vaults) | no, integrated |
| Terms, source post, creator quote, resolution evidence | `take_registry` `6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb` | yes (Anchor 1.2, sBPF v3) |

`take_registry` instructions:

| Instruction | Signer | Does |
|---|---|---|
| `init_config` / `set_roles` | admin | sets the curator and resolver keys |
| `register_take` | curator | records terms, post, quote and the linked bet vault (must be owned by pm-AMM) |
| `confirm_take` | creator wallet | flips a take from "quoted" to "creator confirmed" |
| `record_resolution` | resolver | stores the observed price and evidence; the program derives the outcome |
| `close_without_outcome` | curator | marks a take refunded, void or cancelled, each only in its valid window |

Prices are stored as `mantissa × 10^expo`, so a BONK threshold of $0.000002 compares exactly.

## Why CoinGecko

Creators on X mostly call long-tail tokens, not just SOL and BTC. CoinGecko's on-chain DEX data
covers any token with a pool, so a take can be "$TOKEN above X" for tokens that no oracle lists.
We use it in four places:

- **Settlement:** `/onchain/networks/{network}/pools/{pool}/ohlcv/minute`. The rule is the mean of
  the 5 one-minute closes ending at the deadline, so a single trade at the deadline cannot flip the
  outcome. A minute with no trades carries the previous close.
- **Listing guard:** a take is refused if its pool has under $50k of liquidity.
- **Price charts:** the take page charts the pool price (2H, 12H, 3D, 30D, with a hover readout) against the threshold, and every feed row shows the current price, 24h change and a sparkline. Pool name, DEX, liquidity and volume come from the same API.
- **Evidence:** the public GeckoTerminal URL for the exact candles used, plus a hash of the raw
  response, recorded on-chain.

We do not settle on the aggregated `/coins/{id}/market_chart/range` endpoint: 1-minute data there
is Enterprise-only and CoinGecko documents that values may be revised for up to 2 days. The API key
stays server-side (keeper and Next.js route handlers) and never reaches the browser.

## Trust model, stated plainly

The resolver is a disclosed signing key run by the keeper. It cannot record a price and an outcome
that disagree, because the program computes the outcome, and it publishes the evidence URL and
hash. It is still trusted to report the price honestly. If it never resolves, the bet vault's void
path refunds every stake after a grace period. Outside traders holding only one side get nothing
from a void; the UI says so.

## Repo

```
programs/take_registry/   Anchor program (Rust)
services/keeper/          keeper loop, take:new CLI, CoinGecko price adapter (TypeScript)
packages/shared/          program IDs, exact price encoding, canonical terms hash, IDL
apps/web/                 Next.js 16 app (TypeScript): feed, take page, slip, receipts, share images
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

`apps/web/.env.local`

| Variable | Needed | What |
|---|---|---|
| `COINGECKO_API_KEY` | recommended | used only by `/api/candles` and `/api/pool`, server-side |
| `NEXT_PUBLIC_RPC_URL` | optional | devnet RPC for the browser; a free tier without `getProgramAccounts` works |
| `SPONSOR_SECRET` | yes, for new visitors | JSON byte array of a devnet keypair that tops up burner wallets with fee SOL |

Keypairs live in `keys/` (gitignored): `curator.json` must hold devnet SOL, since it creates bet
vaults (~0.05 SOL each) and registers takes.

### Keeper

```bash
pnpm --filter @backtake/keeper start
```

Every 15 seconds it walks every open take:

| State | Action |
|---|---|
| challenge closed, both sides staked | `launchBetVault` (must happen while more than 5 minutes of trading remain) |
| challenge closed, cannot launch | mark the take refunded; challengers reclaim their stakes |
| deadline + 90 s passed | read CoinGecko, `resolveBetVault`, `record_resolution`, `settleBetVault` |
| no usable price for 6 hours | mark the take void; the bet vault refunds everyone after its grace period |

Every step is re-derived from chain state, so a crash or restart mid-step is safe. Logs go to
`services/keeper/keeper.log`.

### Open a take

```bash
pnpm --filter @backtake/keeper take:new \
  --handle @someone --post https://x.com/someone/status/123 \
  --quote "SOL closes above 67.5 tomorrow" \
  --asset SOL --pool Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE --above 67.5 \
  --deadline 2026-12-06T00:00Z --challenge-mins 60
```

Options: `--deadline +30m` for relative deadlines, `--side no` when the creator's call is "below",
`--creator-wallet <pubkey>` to let the creator confirm the take, `--window-secs`, `--min-total`,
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

- A full take with no manual steps: challenge, launch 5 seconds after the challenge closed, live
  trading, CoinGecko resolution (SOL 5-minute mean $66.48 against a $67 threshold, so NO), evidence
  recorded, settlement.
- Backing, fading and live trading clicked through the UI from fresh browser wallets, with no
  console errors.
- The refund path for a bet vault that cannot launch.
- Long-tail takes on WIF and on BONK at $0.000002.
- No horizontal overflow at a 390 px phone viewport.

## Known limits

- The keeper is not deployed yet; takes only progress while it runs.
- No Phantom or wallet-adapter support yet, so `confirm_take` has no UI.
- Takes are opened from the CLI by a curator. There is no X scraping or self-serve listing.
- The only contract is "strictly above at the deadline". "Touches at any point" is a different
  contract and is not supported.

Data by CoinGecko API.

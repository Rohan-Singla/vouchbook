# Back the Take: architecture

Status: draft v1, 2026-12-04. Target: Solana "Perps and Prediction Markets" hackathon,
submissions close **Tue 2026-12-08, 4:00pm ET**. Devnet only.

## 1. Product in one paragraph

A creator posts a price call on X ("SOL closes above $70 on Friday"). Back the Take turns it into
a **take**: an explicit contract with an asset, threshold, deadline and price source, linked to the
original post. The creator can **back** their own take with a stake. Followers either **back** it
(same side) or **fade** it (other side). Stakes set the opening odds. When the challenge window
closes, part of the pot becomes a live pm-AMM market anyone can trade until the deadline. At the
deadline a resolver reads the price, the market settles, winners claim, and the take gets a
permanent receipt: who called it, who backed it, who faded it, and what happened.

## 2. Key decision: build on the pm-AMM **bet vault**

The pm-AMM program (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, same ID on devnet and
mainnet) ships a primitive called a **bet vault** that matches the creator-challenge model almost
exactly (source: `doc/bet-vault-v2.md` and `llms.txt` in `sparkfun-labs/pm-amm`):

| Bet vault step | SDK call | Back the Take meaning |
|---|---|---|
| create | `send.createBetVault({ name, commitDurationSecs, marketDurationSecs, minTotal, lpBps, resolver, voidGraceSecs })` | curator opens a take |
| commit | `send.betCommit(vault, "yes" \| "no", amount)` | creator backs; followers back or fade |
| launch | `send.launchBetVault(vault)` (authority or resolver, after commit window) | challenge closes, live market opens |
| trade | `send.swap(market, direction, amountRaw, minOutRaw)` | anyone trades the live odds |
| resolve | `send.resolveBetVault(vault, side)` (resolver only, after market end) | resolver applies the published rule |
| settle | `send.settleBetVault(vault)` (permissionless) | pot is split |
| claim | `send.claimBet(vault)` / `send.claimWinnings(market)` | challengers / traders collect |
| refund | `send.refundBet(vault)` | nobody faded: everyone gets stake back |
| void | `send.voidBetVault(vault)` (permissionless after grace) | resolver never showed up: pro-rata refund |

Why this over a custom escrow program:

- No settlement Rust to write or audit in four days. The vault already handles payouts, the
  one-sided refund case and the "resolver disappeared" case.
- It makes us eligible for the **pm-AMM bounty**, which requires the pm-AMM to be core, not a side
  feature. Here it is the entire settlement layer.
- The bet vault design guarantees a winning challenger never gets back less than their stake (the
  LP cap), so outside trading cannot hurt the people who took a side.

Known limits we must show in the UI (from the bet vault doc):

- Outside traders holding one side get nothing if a vault is voided. Only challengers are refunded.
- The 2% swap fee applies to USDC legs of AMM trades. Commits into the vault are not swaps.
- Resolution is by a signing key. There is no oracle in the pm-AMM. We disclose the resolver.

## 3. System overview

```
                 +-------------------------------+
  X post  ---->  |  Curator CLI (TS)             |  writes terms, opens take
  (manual)       |  - createBetVault             |
                 |  - register_take (registry)   |
                 +---------------+---------------+
                                 |
                                 v
 +---------------------- Solana devnet -------------------------------+
 |  pm-AMM program (bet vaults, markets, swaps)   <- not ours         |
 |  take_registry program (Anchor, Rust)          <- ours             |
 |    Take PDA: creator, post URL, terms, terms_hash, bet_vault,      |
 |              resolution { observed_price, source, evidence, sig }  |
 +-------------^--------------------------------^---------------------+
               |                                |
   reads + user txs                     launch / resolve / settle
               |                                |
 +-------------+--------------+   +-------------+------------------+
 |  web (Next.js, TypeScript) |   |  keeper (Node, TypeScript)     |
 |  feed, take page, trade,   |   |  - polls takes by state        |
 |  positions, claim, receipt |   |  - launches after commit window|
 |  burner wallet + Phantom   |   |  - reads price at deadline     |
 +----------------------------+   |  - resolveBetVault + records   |
                                  |    evidence in registry        |
                                  |  - settleBetVault              |
                                  +---------------+----------------+
                                                  |
                                          price source adapter
                                    (Coinbase candles now, Pyth if keyed)
```

## 4. Components

### 4.1 `programs/take_registry` (Anchor, Rust)

A small program whose job is accountability: terms are written on-chain **before** the challenge
opens, and the resolution evidence is written on-chain next to them. It also removes the need for
a database, since the web app reads everything from chain.

Accounts:

- `Config` PDA: `curator` (may open takes), `resolver` (may record outcomes).
- `Take` PDA (seed: `["take", take_id]`):
  - attribution: `creator_handle`, `post_url`, `creator_wallet: Option<Pubkey>`,
    `mode: Quoted | Confirmed`
  - terms: `asset` (e.g. `SOL`), `comparator` (`Above`; MVP supports strictly-above only),
    `threshold_e6`, `commit_end_ts`, `deadline_ts`, `price_source` (enum), `max_staleness_secs`,
    `terms_hash` (sha256 of the canonical terms JSON)
  - link: `bet_vault: Pubkey`, `creator_side: Yes | No`
  - resolution: `observed_price_e6`, `observed_ts`, `outcome`, `evidence_uri`, `status`

Instructions: `init_config`, `register_take` (curator), `confirm_take` (creator wallet signs,
flips `Quoted` to `Confirmed`), `record_resolution` (resolver), `cancel_take` (curator, only
before launch).

Terms are immutable after `register_take`. A creator editing or deleting the X post changes
nothing on-chain.

### 4.2 `services/keeper` (Node, TypeScript)

One long-running process with two keys: **curator** (bet vault authority) and **resolver**.

Loop every ~15s (respects devnet RPC rate limits):

1. Takes past `commit_end_ts`, not launched: if both sides have stake, `launchBetVault`; if
   one-sided, leave it for challengers to `refundBet` and mark the take `Refunded`.
2. Takes past `deadline_ts`, not resolved: fetch the observation, decide YES/NO by the published
   rule, `resolveBetVault`, then `record_resolution` in the registry, then `settleBetVault`.
3. If the observation is missing or stale: do not resolve. Retry until `max_staleness_secs` is
   exceeded, then leave it to the bet vault's void path (everyone refunded) and mark it `Void`.

Also hosts the curator CLI: `pnpm take:new --handle @x --post <url> --asset SOL --above 70
--deadline 2026-12-06T00:00Z --commit-mins 60`.

### 4.3 Price source adapter

Interface: `observe(asset, deadlineTs) -> { price, ts, source, evidenceUrl } | Unavailable`.

Observation rule for the MVP: **the close of the 1-minute candle that ends at the deadline**.

- `coinbase` (works today, no key): `GET api.exchange.coinbase.com/products/SOL-USD/candles`,
  verified live on 2026-12-04.
- `pyth` (preferred for the pitch): Hermes historical price at a timestamp. **Blocked:** since the
  Pyth Core upgrade on 2026-08-26, Hermes requires an API key. Unauthenticated calls return
  `401 unauthorized` (verified 2026-12-04). Needs a free-trial key from Pyth Terminal.
- `coingecko` (**primary**, decided 2026-12-04): on-chain pool OHLCV,
  `/networks/solana/pools/{pool}/ohlcv/minute`. The pool is fixed in the terms. Rule: mean of the
  1-minute closes over the 5 minutes ending at the deadline. Verified live without a key on the
  public GeckoTerminal host; the Analyst key raises rate limits. We do **not** resolve on the
  aggregated `/coins/{id}/market_chart/range` endpoint: 1-minute data there is Enterprise only and
  its docs say values "may be revised for up to 2 days", which would let the evidence change after
  settlement.
- Pyth is not needed for the MVP. Its advantage is signed prices that a program can verify, which
  only matters if resolution moves on-chain, and that is out of scope.

### 4.5 CoinGecko and the Long Tail hackathon

Long Tail (CoinGecko API + Superteam, build window 1 to 15 December, submissions via Superteam
Earn by 15 December 23:59 UTC per secondary coverage) rewards projects built on CoinGecko data.
Where CoinGecko fits, in order of value:

1. **Long-tail takes.** Creators on X call memecoins and small caps far more than they call SOL.
   CoinGecko's on-chain data covers DEX-traded tokens Pyth and Coinbase do not list, so it lets the
   take template extend from "SOL above X" to "$TOKEN above X" for any token with a pool.
2. **Resolution source** for those takes (price at the deadline, with the API response saved as
   evidence).
3. **Context on the take page:** price chart against the threshold, market cap, volume, liquidity.
4. **Take builder:** token search when the curator opens a take.

Rule to respect: screens that show CoinGecko data must carry "Data by CoinGecko API". Leaked API
keys disqualify, so the key stays server-side in the keeper and a Next.js route handler.

Risk specific to long-tail takes: a thin token can be pushed across the threshold at the deadline
by someone who holds a side. Mitigations: a minimum pool liquidity to list a take, and resolving on
a short average (for example the mean of the 1-minute closes over the last 5 minutes) rather than
one print. This is a terms field, fixed before the challenge opens.

### 4.4 `apps/web` (Next.js App Router, TypeScript)

Pages:

- `/` feed: takes grouped by status (Challenge open, Live, Resolved). Each card shows the source
  post, creator, terms in one line, current odds, pot size and countdown.
- `/take/[id]`: the contract in plain words, the source post, back/fade during the challenge,
  live trading after launch, the challenger list, the price chart against the threshold.
- `/take/[id]/receipt`: shareable result card with observed price, evidence link, settlement tx,
  and each side's outcome. OG image for X unfurls.
- `/creator/[handle]`: every supported take by that creator and its result. No ranking.
- `/me`: positions and claimables.

Wallets: the pm-AMM **burner wallet kit** by default (judges trade in one tap, auto-funded with
mUSDC and SOL), plus Phantom/Solflare through wallet-standard for real users.

Design direction: dark only, dense and editorial rather than glossy. One accent colour, monospaced
numerals, no gradients-on-everything. Details settled in `brand.md` before UI work starts.

## 5. Take lifecycle

```
Registered --(commit window)--> Challenge open --(commit_end_ts)--+--> Live --(deadline)--> Resolving
                                                                    |                          |
                                                                    +--> Refunded (one-sided)  +--> Resolved --> Settled
                                                                                               +--> Void (no valid price)
```

## 6. Repo layout

```
backtake/
  programs/take_registry/     Anchor program (Rust)
  services/keeper/            keeper loop, curator CLI, price adapters (TS)
  packages/shared/            take types, terms hashing, PDA helpers, registry IDL client (TS)
  apps/web/                   Next.js app (TS)
  ARCHITECTURE.md
```

pnpm workspaces. Anchor 0.32.1, solana-cli 3.1.14 and Node 26 are already installed.

## 7. Build order (four days)

1. **Spike, today:** run a full bet vault lifecycle on devnet from a script (create, two commits,
   launch, swap, resolve, settle, claim). About five minutes of chain time. This proves the core
   before anything else is built.
2. Registry program + tests, deployed to devnet.
3. Keeper with the Coinbase adapter, curator CLI.
4. Web: feed and take page with back/fade, then live trading, then claims and receipts.
5. Deploy web, run the keeper somewhere always-on, seed real takes, get people using it (traction
   is the top criterion for the pm-AMM bounty).
6. Demo video and submission before Tue 4:00pm ET.

## 8. Out of scope for the hackathon

X scraping or X login, arbitrary natural-language markets, "touches" contracts, creator scores or
rankings, mainnet, on-chain oracle verification of the resolution.

## 9. Open questions

- Resolution source: Coinbase candles (works now), Pyth (needs an API key) or CoinGecko (needs
  the Long Tail Analyst key; required if we enter Long Tail).
- Whether submitting the same project to both hackathons is allowed (not yet checked against
  either official rules page).
- Where the keeper runs during judging.
- Whether to verify creator handles beyond a wallet signature.

## 10. Verified on devnet (2026-12-04)

- **Bet vault lifecycle works end to end** (`spikes/bet-vault/lifecycle.cjs`, vault
  `AfRWmgCyJ498cXUHxmK9o9V2UqFpdaPZZjCWqQZHFtd4`). Creator backed YES with 30, fader took NO with
  20, the vault launched at 60% YES with 25 mUSDC as AMM liquidity, a trader bought YES with 5
  (price moved to 66.3%), YES resolved. Net: creator +17.19, fader -20.00, trader +2.76.
- **Refund path works**: a vault that cannot launch refunds both sides 1:1 (`refundBet`).
- **Launch timing rule**: `launch_bet_vault` requires `market_end_ts > now + 300`. The keeper must
  launch promptly after the challenge closes, and every take needs more than 5 minutes between
  `commit_end_ts` and the deadline, plus headroom for the keeper. If the keeper misses that
  window, the vault can only be refunded.
- **Toolchain**: devnet only accepts new deployments built for sBPF v3 (SIMD-0500). The program
  builds with Anchor 1.2.2 and Agave 4.4.2, installed side by side with the global Anchor 0.32.1 /
  Solana 3.1.14. Run `source scripts/toolchain.sh` before `anchor build`.
- **take_registry** is deployed at `6DEH1jQgr5ZN2Wm11E4r99JFEVQsVQPkst5mmHSTbsgb`; config PDA
  `G3jYUjo29zcH6xiy1EVTMSVkx1UrPGkEAc9NLJuct9q` with the curator key as both curator and resolver.
- **CoinGecko adapter** returns the 5-minute mean from both the public GeckoTerminal host and
  the Analyst `pro-api` host. The key is sent as a header, so evidence URLs never contain it.
